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

  it("reads nothing for a wrong code, a second room or a room that is not open", async () => {
    const load = vi.fn(() => Promise.resolve({ bestStars: {}, allOpen: false }));
    const { connect } = harness(nothing, load);
    const host = connect("u1");
    const created = (await host("room:create", {})) as { room: { code: string } };
    load.mockClear();
    const wrong = created.room.code === "AAAAAA" ? "BBBBBB" : "AAAAAA";
    expect(await connect("u2")("room:join", { code: wrong })).toEqual({
      ok: false,
      code: "room_not_found",
    });
    const again = { ok: false, code: "already_in_room" };
    expect(await host("room:create", {})).toEqual(again);
    expect(await host("room:join", { code: created.room.code })).toEqual(again);
    expect(load).not.toHaveBeenCalled();
  });

  it("reads once and takes one slot for two requests at once", async () => {
    const load = vi.fn(() => Promise.resolve({ bestStars: {}, allOpen: false }));
    const { rooms, connect } = harness(nothing, load);
    const refused = { ok: false, code: "already_in_room" };

    const host = connect("u1");
    const [first, second] = await Promise.all([host("room:create", {}), host("room:create", {})]);
    expect(first).toMatchObject({ ok: true });
    expect(second).toEqual(refused);

    const code = rooms.findByUser("u1")?.code ?? "";
    // The same user on two connections.
    const joins = await Promise.all([
      connect("u2")("room:join", { code }),
      connect("u2")("room:join", { code }),
    ]);
    expect(joins[1]).toEqual(refused);
    expect(load).toHaveBeenCalledTimes(2);
    expect(rooms.get(code)?.toState().players).toHaveLength(2);
  });

  it.each(["success", "error", "limit", "disconnect"] as const)(
    "takes a new request after a pending one ended by %s",
    async (end) => {
      let settle: (fail: boolean) => void = () => undefined;
      const load = vi.fn(
        () =>
          new Promise<StageProgress>((resolve, reject) => {
            settle = (fail) =>
              fail ? reject(new Error("down")) : resolve({ bestStars: {}, allOpen: false });
          }),
      );
      const { rooms, connect, clock } = harness(nothing, load);
      const host = connect("u1");
      const pending = host("room:create", {});
      if (end === "disconnect") (host.socket as { connected: boolean }).connected = false;
      if (end === "limit") clock.advance(LIMITS.progressReadTimeoutMs);
      else settle(end === "error");
      await pending;
      rooms.leave("u1");

      load.mockImplementation(() => Promise.resolve({ bestStars: {}, allOpen: false }));
      expect(await connect("u1")("room:create", {})).toMatchObject({ ok: true });
    },
  );

  it("reads again for a host who leaves after the last retry and makes a new room", async () => {
    let down = true;
    const first = listStages()[0] ?? "";
    const load = vi.fn(() =>
      down
        ? Promise.reject(new Error("down"))
        : Promise.resolve({ bestStars: { [first]: 1 }, allOpen: false }),
    );
    const { connect, clock } = harness(nothing, load);
    const host = connect("u1");
    await host("room:create", {});
    for (const delay of LIMITS.progressRetryDelaysMs) {
      await clock.advanceAsync(delay);
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(load).toHaveBeenCalledTimes(1 + LIMITS.progressRetryDelaysMs.length);
    down = false;
    await host("room:leave", {});
    const again = (await host("room:create", {})) as { room: { openStages: string[] } };
    expect(again.room.openStages).toHaveLength(2);
  });
});
