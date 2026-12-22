import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRoom } from "../state/room";
import type { RoomState, Snapshot } from "./protocol";
import { createRoomClient, type RoomClient } from "./roomClient";
import { FakeSocket } from "./testing/fakeSocket";

const HOST = "11111111-1111-4111-8111-111111111111";
const ROOM: RoomState = {
  code: "ABC234",
  phase: "lobby",
  hostUserId: HOST,
  levelId: "starter-kitchen",
  openStages: [],
  players: [
    { userId: HOST, slot: 0, displayName: "Host", chefId: "tomato", ready: false, connected: true },
  ],
  matchId: null,
};
const KEYFRAME: Snapshot = {
  tick: 180,
  full: true,
  ack: 0,
  timeLeft: 240,
  score: 0,
  combo: 1,
  players: [],
};

let fake: FakeSocket;
let socket: FakeSocket | null;
let onLeft: ReturnType<typeof vi.fn<() => void>>;
let client: RoomClient;

function ackLast(event: string, response: unknown): void {
  const request = fake.lastEmit(event);
  if (!request?.ack) throw new Error(`no ack for ${event}`);
  request.ack(response);
}

beforeEach(() => {
  vi.useFakeTimers();
  useRoom.setState({ room: null, status: "idle", closedNotice: null });
  fake = new FakeSocket();
  fake.connect();
  fake.serverConnect();
  socket = fake;
  onLeft = vi.fn<() => void>();
  client = createRoomClient(() => socket?.asGameSocket() ?? null, onLeft);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("room client", () => {
  it("join upper-cases the code and passes an error ack through", async () => {
    const pending = client.join("abc234");
    expect(fake.lastEmit("room:join")?.payload).toEqual({ code: "ABC234" });
    ackLast("room:join", { ok: false, code: "room_full" });
    await expect(pending).resolves.toEqual({ ok: false, code: "room_full" });
  });

  it("resolves timeout when no ack comes in 5 s, and ignores a late ack", async () => {
    const pending = client.join("abc234");
    await vi.advanceTimersByTimeAsync(4999);
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ ok: false, code: "timeout" });
    ackLast("room:join", { ok: true, room: ROOM });
    expect(useRoom.getState().room).toBeNull();
  });

  it("honours a custom timeout", async () => {
    client = createRoomClient(() => fake.asGameSocket(), onLeft, 100);
    const pending = client.start();
    await vi.advanceTimersByTimeAsync(100);
    await expect(pending).resolves.toEqual({ ok: false, code: "timeout" });
  });

  it("clears the timeout timer when the ack arrives, and ignores a second ack", async () => {
    const pending = client.setReady(true);
    expect(vi.getTimerCount()).toBe(1);
    ackLast("room:setReady", { ok: true });
    expect(vi.getTimerCount()).toBe(0);
    ackLast("room:setReady", { ok: false, code: "wrong_phase" });
    await expect(pending).resolves.toEqual({ ok: true, value: null });
  });

  it("resolves offline at once and emits nothing while disconnected", async () => {
    fake.serverDisconnect();
    await expect(client.join("abc234")).resolves.toEqual({ ok: false, code: "offline" });
    socket = null;
    await expect(client.create()).resolves.toEqual({ ok: false, code: "offline" });
    expect(fake.emitted).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resolves a pending request offline when the connection drops, and removes its listener", async () => {
    const before = fake.listenerCount();
    const pending = client.leave();
    fake.serverDisconnect();
    await expect(pending).resolves.toEqual({ ok: false, code: "offline" });
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.listenerCount()).toBe(before);
    expect(onLeft).not.toHaveBeenCalled();
  });

  it("removes its disconnect listener when the ack arrives", () => {
    void client.start();
    ackLast("room:start", { ok: true });
    expect(fake.listenerCount()).toBe(0);
  });

  it("sends {} for the requests without fields", () => {
    void client.create();
    void client.leave();
    void client.start();
    void client.restart();
    void client.backToLobby();
    void client.resync();
    expect(fake.emitted.map((e) => [e.event, e.payload])).toEqual([
      ["room:create", {}],
      ["room:leave", {}],
      ["room:start", {}],
      ["room:restart", {}],
      ["room:backToLobby", {}],
      ["room:resync", {}],
    ]);
  });

  it("sends the fields of setReady, setChef and setLevel", () => {
    void client.setReady(false);
    void client.setChef("onion");
    void client.setLevel("rooftop-grill");
    expect(fake.emitted.map((e) => [e.event, e.payload])).toEqual([
      ["room:setReady", { ready: false }],
      ["room:setChef", { chefId: "onion" }],
      ["room:setLevel", { levelId: "rooftop-grill" }],
    ]);
  });

  it("create resolves the room and puts it in the store", async () => {
    const pending = client.create();
    ackLast("room:create", { ok: true, room: ROOM });
    await expect(pending).resolves.toEqual({ ok: true, value: ROOM });
    expect(useRoom.getState().room).toEqual(ROOM);
  });

  it("a successful join resolves the room and puts it in the store", async () => {
    const pending = client.join("abc234");
    ackLast("room:join", { ok: true, room: ROOM });
    await expect(pending).resolves.toEqual({ ok: true, value: ROOM });
    expect(useRoom.getState().room).toEqual(ROOM);
  });

  it("a failed join leaves the store alone", async () => {
    const pending = client.join("abc234");
    ackLast("room:join", { ok: false, code: "room_not_found" });
    await pending;
    expect(useRoom.getState().room).toBeNull();
  });

  it("a successful leave calls onLeft; a failed one does not", async () => {
    const failed = client.leave();
    ackLast("room:leave", { ok: false, code: "not_in_room" });
    await expect(failed).resolves.toEqual({ ok: false, code: "not_in_room" });
    expect(onLeft).not.toHaveBeenCalled();

    const done = client.leave();
    expect(fake.lastEmit("room:leave")?.payload).toEqual({});
    ackLast("room:leave", { ok: true });
    await expect(done).resolves.toEqual({ ok: true, value: null });
    expect(onLeft).toHaveBeenCalledTimes(1);
  });

  it("resync gives the room and the keyframe, or null when the keyframe is absent", async () => {
    const withKeyframe = client.resync();
    ackLast("room:resync", { ok: true, room: ROOM, keyframe: KEYFRAME });
    await expect(withKeyframe).resolves.toEqual({
      ok: true,
      value: { room: ROOM, keyframe: KEYFRAME },
    });
    const without = client.resync();
    ackLast("room:resync", { ok: true, room: ROOM });
    await expect(without).resolves.toEqual({ ok: true, value: { room: ROOM, keyframe: null } });
    expect(useRoom.getState().room).toEqual(ROOM);
  });

  it.each([
    ["not an object", "yes"],
    ["null", null],
    ["ok without the room", { ok: true }],
    ["an unknown error code", { ok: false, code: "bogus" }],
    ["a malformed room", { ok: true, room: { ...ROOM, code: "nope" } }],
  ])("resolves an ack that is %s as invalid_payload without throwing", async (_, response) => {
    const pending = client.join("abc234");
    expect(() => ackLast("room:join", response)).not.toThrow();
    await expect(pending).resolves.toEqual({ ok: false, code: "invalid_payload" });
    expect(useRoom.getState().room).toBeNull();
  });
});
