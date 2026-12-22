import { listStages } from "@kc/game-content";
import { describe, expect, it, vi } from "vitest";
import { createUnitTestDeps } from "../testing/deps";
import { RoomManager } from "../rooms/RoomManager";
import { ManualClock } from "../time/manualClock";
import { LIMITS } from "../config/limits";
import { ProgressReads } from "./progressReads";
import type { StageProgress } from "../rooms/stages";
import { silentLogger } from "../util/logger";
import { registerRoomHandlers, type MatchLauncher } from "./roomHandlers";
import { SocketGuard } from "./socketGuard";
import type { KcSocket } from "./types";

type Listener = (payload: unknown, ack?: unknown) => void;

/** A room manager and a way to connect fake sockets whose requests return their ack. */
function harness(
  launcher: MatchLauncher,
  load: (userId: string) => Promise<StageProgress> = () =>
    Promise.resolve({ bestStars: {}, allOpen: false }),
) {
  const deps = createUnitTestDeps();
  const rooms = new RoomManager({
    clock: new ManualClock(),
    random: deps.random,
    catalog: deps.catalog,
    logger: silentLogger,
  });
  const clock = new ManualClock();
  const progress = new ProgressReads({
    service: { load, unknown: { bestStars: {}, allOpen: false } },
    rooms,
    clock,
    logger: silentLogger,
  });
  rooms.addListener(progress);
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
      progress,
      guard: new SocketGuard(new ManualClock()),
      logger: silentLogger,
      launcher,
    });
    const send = async (event: string, payload: unknown): Promise<unknown> => {
      const ack = vi.fn();
      listeners.get(event)?.(payload, ack);
      // room:create and room:join answer after the player's progress was read.
      await vi.waitFor(() => expect(ack).toHaveBeenCalled());
      return ack.mock.calls[0]?.[0];
    };
    return Object.assign(send, { socket });
  };
  return { rooms, connect, clock };
}

describe("registerRoomHandlers", () => {
  it("still acks ok when the launcher throws on room:start", async () => {
    const { connect } = harness({
      launch() {
        throw new Error("boom");
      },
      keyframeFor: () => undefined,
      playerLeft: () => undefined,
    });
    const host = connect("u1");
    const guest = connect("u2");
    const created = (await host("room:create", {})) as { room: { code: string } };
    expect(created).toMatchObject({ ok: true });
    expect(await guest("room:join", { code: created.room.code })).toMatchObject({ ok: true });
    await host("room:setReady", { ready: true });
    await guest("room:setReady", { ready: true });
    expect(await host("room:start", {})).toEqual({ ok: true });
  });

  it("removes a leaver's chef during a match only, while they still own the slot", async () => {
    const seen: [string, number, string | undefined][] = [];
    const holder: { rooms?: RoomManager } = {};
    const { rooms, connect } = harness({
      launch: () => undefined,
      keyframeFor: () => undefined,
      playerLeft(userId, slot) {
        seen.push([userId, slot, holder.rooms?.findByUser(userId)?.code]);
      },
    });
    holder.rooms = rooms;
    const host = connect("u1");
    const guest = connect("u2");
    const created = (await host("room:create", {})) as { room: { code: string } };
    const { code } = created.room;
    await guest("room:join", { code });
    expect(await guest("room:leave", {})).toEqual({ ok: true });
    expect(seen).toEqual([]);
    await guest("room:join", { code });
    await host("room:setReady", { ready: true });
    await guest("room:setReady", { ready: true });
    expect(await host("room:start", {})).toEqual({ ok: true });
    expect(await guest("room:leave", {})).toEqual({ ok: true });
    expect(seen).toEqual([["u2", 1, code]]);
    expect(rooms.findByUser("u2")).toBeUndefined();
  });

  const nothing: MatchLauncher = {
    launch: () => undefined,
    keyframeFor: () => undefined,
    playerLeft: () => undefined,
  };

  it("gives a player whose progress cannot be read only the first stage", async () => {
    const { rooms, connect } = harness(nothing, () => Promise.reject(new Error("database down")));
    const host = connect("u1");
    expect(await host("room:create", {})).toMatchObject({ ok: true });
    expect(rooms.findByUser("u1")?.player("u1")?.progress).toEqual({
      bestStars: {},
      allOpen: false,
    });
    expect(await host("room:setLevel", { levelId: listStages()[1] })).toEqual({
      ok: false,
      code: "level_locked",
    });
  });

  it("creates and joins nothing for a socket that left while its progress was read", async () => {
    const releases: (() => void)[] = [];
    const slow = (): Promise<StageProgress> =>
      new Promise((resolve) => releases.push(() => resolve({ bestStars: {}, allOpen: false })));
    const { rooms, connect } = harness(nothing, slow);
    const host = connect("u1");
    const created = host("room:create", {});
    host.socket.connected = false;
    releases[0]?.();
    expect(await created).toEqual({ ok: false, code: "not_in_room" });
    expect(rooms.findByUser("u1")).toBeUndefined();
    expect(rooms.roomCount()).toBe(0);
  });

  it("answers within the browser's patience when the read hangs, and reads again", async () => {
    let slow = true;
    const { rooms, connect, clock } = harness(nothing, () =>
      slow
        ? new Promise<StageProgress>(() => undefined)
        : Promise.resolve({ bestStars: { [listStages()[0] ?? ""]: 1 }, allOpen: false }),
    );
    const host = connect("u1");
    const created = host("room:create", {});
    clock.advance(LIMITS.progressReadTimeoutMs);
    expect(await created).toMatchObject({ ok: true, room: { openStages: [listStages()[0]] } });
    slow = false;
    await clock.advanceAsync(LIMITS.progressRetryDelaysMs[0] ?? 0);
    await vi.waitFor(() => expect(rooms.findByUser("u1")?.toState().openStages).toHaveLength(2));
  });
});
