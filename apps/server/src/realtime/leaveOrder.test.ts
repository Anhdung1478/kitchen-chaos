// The order a client relies on when a player leaves mid-match: the room is told first, the match
// after. The HUD says "left the match" (not "disconnected") only when the player is already gone
// from `room:state` as `playerLeft` arrives.
import type { GameEvent, RoomState } from "@kc/shared";
import { describe, expect, it, vi } from "vitest";
import { createStaticCatalog } from "../content/catalog";
import { FakeEngine } from "../match/fakeEngine";
import { MatchCoordinator } from "../match/MatchCoordinator";
import { RoomManager } from "../rooms/RoomManager";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { scriptedRandom } from "../util/random";
import { ConnectionRegistry } from "./connections";
import { createRoomBroadcaster, registerRoomHandlers } from "./roomHandlers";
import { SocketGuard } from "./socketGuard";
import type { KcServer, KcSocket } from "./types";

type Listener = (payload: unknown, ack: (response: unknown) => void) => void;
type Sent = { event: string; payload: unknown };

describe("leaving a match", () => {
  it("sends room:state without the leaver before the playerLeft match event", async () => {
    const clock = new ManualClock();
    const random = scriptedRandom({});
    const rooms = new RoomManager({
      clock,
      random,
      catalog: createStaticCatalog("test"),
      logger: silentLogger,
    });
    // Everything the room's channel receives, in the order it is sent.
    const sent: Sent[] = [];
    const emit = (event: string, payload: unknown) => void sent.push({ event, payload });
    const io = { to: () => ({ emit }), in: () => ({ socketsLeave: () => undefined }) };
    const coordinator = new MatchCoordinator({
      engine: new FakeEngine(),
      clock,
      random,
      rooms,
      out: { toUser: () => undefined, toRoom: (_code, event, payload) => emit(event, payload) },
      logger: silentLogger,
    });
    rooms.addListener(createRoomBroadcaster(io as unknown as KcServer, new ConnectionRegistry()));
    rooms.addListener(coordinator);

    const connect = (userId: string) => {
      const listeners = new Map<string, Listener>();
      const socket = {
        id: userId,
        connected: true,
        data: { user: { userId, displayName: userId, chefId: "onion" } },
        on: (event: string, listener: Listener) => listeners.set(event, listener),
        join: vi.fn(),
        leave: vi.fn(),
      } as unknown as KcSocket;
      registerRoomHandlers(socket, {
        rooms,
        profiles: { setChef: vi.fn() } as never,
        progress: {
          whileEntering: async (_userId: string, run: (read: unknown) => unknown) =>
            run({ progress: { bestStars: {}, allOpen: false }, read: true }),
        } as never,
        guard: new SocketGuard(clock),
        logger: silentLogger,
        launcher: coordinator,
      });
      return async (event: string, payload: unknown): Promise<unknown> => {
        const ack = vi.fn();
        listeners.get(event)?.(payload, ack);
        await vi.waitFor(() => expect(ack).toHaveBeenCalled());
        return ack.mock.calls[0]?.[0];
      };
    };

    const host = connect("u1");
    const guest = connect("u2");
    const created = (await host("room:create", {})) as { room: { code: string } };
    expect(await guest("room:join", { code: created.room.code })).toMatchObject({ ok: true });
    await host("room:setReady", { ready: true });
    await guest("room:setReady", { ready: true });
    expect(await host("room:start", {})).toEqual({ ok: true });
    clock.advance(4000); // past the countdown
    sent.length = 0;

    expect(await guest("room:leave", {})).toEqual({ ok: true });
    clock.advance(100);

    const told = sent.findIndex(
      (s) =>
        s.event === "room:state" &&
        !(s.payload as RoomState).players.some((p) => p.userId === "u2"),
    );
    const left = sent.findIndex(
      (s) =>
        s.event === "match:events" &&
        (s.payload as GameEvent[]).some((e) => e.e === "playerLeft" && e.slot === 1),
    );
    expect(told).toBeGreaterThanOrEqual(0);
    expect(left).toBeGreaterThan(told);
    coordinator.stopAll();
  });
});
