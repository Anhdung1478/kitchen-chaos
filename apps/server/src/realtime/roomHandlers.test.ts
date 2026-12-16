import { describe, expect, it, vi } from "vitest";
import { createUnitTestDeps } from "../testing/deps";
import { RoomManager } from "../rooms/RoomManager";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { registerRoomHandlers } from "./roomHandlers";
import { SocketGuard } from "./socketGuard";
import type { KcSocket } from "./types";

type Listener = (payload: unknown, ack?: unknown) => void;

describe("registerRoomHandlers", () => {
  it("still acks ok when the launcher throws on room:start", () => {
    const deps = createUnitTestDeps();
    const rooms = new RoomManager({
      clock: new ManualClock(),
      random: deps.random,
      catalog: deps.catalog,
      logger: silentLogger,
    });
    const launcher = {
      launch() {
        throw new Error("boom");
      },
      keyframeFor: () => undefined,
    };
    const connect = (userId: string) => {
      const listeners = new Map<string, Listener>();
      const socket = {
        id: userId,
        data: { user: { userId, displayName: userId, chefId: "onion" } },
        on: (event: string, listener: Listener) => listeners.set(event, listener),
        join: vi.fn(),
        leave: vi.fn(),
      } as unknown as KcSocket;
      registerRoomHandlers(socket, {
        rooms,
        profiles: { setChef: vi.fn() } as never,
        guard: new SocketGuard(new ManualClock()),
        logger: silentLogger,
        launcher,
      });
      return (event: string, payload: unknown): unknown => {
        const ack = vi.fn();
        listeners.get(event)?.(payload, ack);
        return ack.mock.calls[0]?.[0];
      };
    };
    const host = connect("u1");
    const guest = connect("u2");
    const created = host("room:create", {}) as { room: { code: string } };
    expect(created).toMatchObject({ ok: true });
    expect(guest("room:join", { code: created.room.code })).toMatchObject({ ok: true });
    host("room:setReady", { ready: true });
    guest("room:setReady", { ready: true });
    expect(host("room:start", {})).toEqual({ ok: true });
  });
});
