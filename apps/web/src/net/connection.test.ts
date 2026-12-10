import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../i18n/language";
import { createT } from "../i18n/translate";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { useToasts } from "../state/toasts";
import { ConnectionManager, type MatchSink } from "./connection";
import type { RoomState, Snapshot, UserDto } from "./protocol";
import { createRoomClient } from "./roomClient";
import { FakeSocket } from "./testing/fakeSocket";

const USER_A: UserDto = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};
const USER_B: UserDto = {
  id: "22222222-2222-4222-8222-222222222222",
  username: "chef_two",
  displayName: "Chef Two",
  chefId: "onion",
};
const ROOM: RoomState = {
  code: "ABC234",
  phase: "lobby",
  hostUserId: USER_A.id,
  levelId: "starter-kitchen",
  players: [
    {
      userId: USER_A.id,
      slot: 0,
      displayName: "Chef One",
      chefId: "tomato",
      ready: false,
      connected: true,
    },
  ],
  matchId: null,
};
const SNAP: Snapshot = {
  tick: 200,
  full: false,
  ack: 3,
  timeLeft: 230,
  score: 0,
  combo: 1,
  players: [],
};
const en = createT("en");

let sockets: FakeSocket[];
let manager: ConnectionManager;
let expire: ReturnType<typeof vi.fn<(reason: "expired" | "replaced") => void>>;

function latest(): FakeSocket {
  const socket = sockets.at(-1);
  if (!socket) throw new Error("no socket was created");
  return socket;
}

function logIn(user: UserDto = USER_A): void {
  useSession.setState({ status: "authenticated", user, notice: null });
}

function fakeSink(): { [K in keyof MatchSink]: ReturnType<typeof vi.fn<MatchSink[K]>> } {
  return {
    onMatchStart: vi.fn<MatchSink["onMatchStart"]>(),
    onSnapshot: vi.fn<MatchSink["onSnapshot"]>(),
    onEvents: vi.fn<MatchSink["onEvents"]>(),
    onMatchEnd: vi.fn<MatchSink["onMatchEnd"]>(),
    onMatchSaved: vi.fn<MatchSink["onMatchSaved"]>(),
    onConnectionChange: vi.fn<MatchSink["onConnectionChange"]>(),
    onRoomLeft: vi.fn<MatchSink["onRoomLeft"]>(),
  };
}

/** Logged in, connected, and in ROOM. */
function inRoom(): FakeSocket {
  logIn();
  const socket = latest();
  socket.serverConnect();
  socket.fire("room:state", ROOM);
  return socket;
}

beforeEach(() => {
  useLanguage.getState().setLang("en");
  useToasts.setState({ items: [] });
  useRoom.setState({ room: null, status: "idle", closedNotice: null });
  useSession.setState({ status: "anonymous", unreachableReason: null, user: null, notice: null });
  const original = useSession.getState().expire;
  expire = vi.fn(original);
  useSession.setState({ expire });
  sockets = [];
  manager = new ConnectionManager({
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket.asGameSocket();
    },
  });
  manager.start();
});
afterEach(() => {
  manager.stop();
  localStorage.clear();
});

describe("connection manager: session", () => {
  it("connects when the session becomes authenticated", () => {
    expect(sockets).toHaveLength(0);
    expect(useRoom.getState().status).toBe("idle");
    logIn();
    expect(sockets).toHaveLength(1);
    expect(latest().connectCalls).toBe(1);
    expect(useRoom.getState().status).toBe("connecting");
    expect(manager.socket()).toBe(latest().asGameSocket());
    latest().serverConnect();
    expect(useRoom.getState().status).toBe("connected");
  });

  it("connects at start when the session is already authenticated", () => {
    manager.stop();
    logIn();
    expect(sockets).toHaveLength(0);
    manager.start();
    expect(sockets).toHaveLength(1);
    expect(latest().connectCalls).toBe(1);
  });

  it("disconnects, clears the room and removes every listener when the session becomes anonymous", () => {
    const socket = inRoom();
    useSession.setState({ status: "anonymous", user: null });
    expect(socket.disconnectCalls).toBe(1);
    expect(socket.listenerCount()).toBe(0);
    expect(useRoom.getState()).toMatchObject({ room: null, status: "idle" });
    expect(manager.socket()).toBeNull();
  });

  it("disconnects when the session becomes unreachable", () => {
    const socket = inRoom();
    useSession.setState({ status: "unreachable", unreachableReason: "network", user: null });
    expect(socket.disconnectCalls).toBe(1);
    expect(useRoom.getState().room).toBeNull();
  });

  it("does nothing while the session is checking", () => {
    useSession.setState({ status: "checking" });
    expect(sockets).toHaveLength(0);
  });

  it("does not reconnect when the user's display name changes", () => {
    logIn();
    latest().serverConnect();
    useSession.getState().patchUser({ displayName: "Renamed" });
    useSession.setState({ notice: null });
    expect(sockets).toHaveLength(1);
    expect(latest().disconnectCalls).toBe(0);
    expect(useRoom.getState().status).toBe("connected");
  });

  it("disposes the old socket fully before creating one for a new user", () => {
    const first = inRoom();
    useSession.setState({ status: "anonymous", user: null });
    logIn(USER_B);
    expect(sockets).toHaveLength(2);
    expect(first.listenerCount()).toBe(0);
    expect(first.disconnectCalls).toBe(1);
  });

  it("replaces the socket when the user changes without an anonymous step", () => {
    let disposedFirst = false;
    manager.stop();
    manager = new ConnectionManager({
      createSocket: () => {
        const previous = sockets.at(-1);
        disposedFirst = previous === undefined || previous.listenerCount() === 0;
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket.asGameSocket();
      },
    });
    manager.start();
    logIn(USER_A);
    latest().serverConnect();
    logIn(USER_B);
    expect(sockets).toHaveLength(2);
    expect(disposedFirst).toBe(true);
    expect(sockets[0]?.disconnectCalls).toBe(1);
  });

  it("ignores every event fired on a disposed socket", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const old = inRoom();
    useSession.setState({ status: "anonymous", user: null });
    logIn(USER_B);
    const roomBefore = useRoom.getState();
    old.fire("room:state", ROOM);
    old.fire("room:closed", { reason: "idle" });
    old.fire("room:none", {});
    old.fire("session:replaced", {});
    old.fire("connect_error", new Error("unauthorized"));
    old.fire("match:snap", SNAP);
    old.serverConnect();
    old.serverDisconnect("io server disconnect");
    old.io.fire("reconnect_failed");
    expect(useRoom.getState()).toBe(roomBefore);
    expect(useSession.getState()).toMatchObject({ status: "authenticated", user: USER_B });
    expect(expire).not.toHaveBeenCalled();
    expect(useToasts.getState().items).toEqual([]);
    expect(sink.onSnapshot).not.toHaveBeenCalled();
    expect(sink.onConnectionChange).toHaveBeenCalledTimes(2); // true, then false on dispose
  });
});

describe("connection manager: start and stop", () => {
  it("start(); start() subscribes once", () => {
    manager.start();
    logIn();
    expect(sockets).toHaveLength(1);
  });

  it("start(); stop(); start() leaves one live socket and nothing behind", () => {
    logIn();
    const first = latest();
    manager.stop();
    expect(first.disconnectCalls).toBe(1);
    expect(first.listenerCount()).toBe(0);
    expect(useRoom.getState().status).toBe("idle");
    manager.start();
    expect(sockets).toHaveLength(2);
    useSession.setState({ status: "anonymous", user: null });
    expect(latest().disconnectCalls).toBe(1);
    logIn(USER_B);
    expect(sockets).toHaveLength(3);
  });

  it("stop() unsubscribes from the session", () => {
    manager.stop();
    logIn();
    expect(sockets).toHaveLength(0);
  });
});

describe("connection manager: status", () => {
  it("is reconnecting on a drop Socket.IO retries, then connected again", () => {
    logIn();
    latest().serverConnect();
    latest().serverDisconnect("transport close");
    expect(useRoom.getState().status).toBe("reconnecting");
    latest().serverConnect();
    expect(useRoom.getState().status).toBe("connected");
  });

  it("is offline when the server disconnected us", () => {
    logIn();
    latest().serverConnect();
    latest().serverDisconnect("io server disconnect");
    expect(useRoom.getState().status).toBe("offline");
  });

  it("is offline when the manager gives up", () => {
    logIn();
    latest().serverConnect();
    latest().serverDisconnect("ping timeout");
    latest().io.fire("reconnect_failed");
    expect(useRoom.getState().status).toBe("offline");
  });

  it("keeps connecting on a connect error Socket.IO retries, and is offline on one it does not", () => {
    logIn();
    latest().fire("connect_error", new Error("websocket error"));
    expect(useRoom.getState().status).toBe("connecting");
    latest().active = false;
    latest().fire("connect_error", new Error("forbidden_origin"));
    expect(useRoom.getState().status).toBe("offline");
  });
});

describe("connection manager: rooms", () => {
  it("room:state updates the store", () => {
    inRoom();
    expect(useRoom.getState().room).toEqual(ROOM);
  });

  it("room:closed idle clears the room, sets the idle notice, toasts and tells the sink", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    socket.fire("room:closed", { reason: "idle" });
    expect(useRoom.getState()).toMatchObject({ room: null, closedNotice: "idle" });
    expect(useToasts.getState().items).toEqual([
      expect.objectContaining({ variant: "warning", text: en("menu.roomClosedIdle") }),
    ]);
    expect(sink.onRoomLeft).toHaveBeenCalledTimes(1);
  });

  it("room:closed for another reason sets the closed notice", () => {
    const socket = inRoom();
    socket.fire("room:closed", { reason: "shutdown" });
    expect(useRoom.getState()).toMatchObject({ room: null, closedNotice: "closed" });
    expect(useToasts.getState().items).toEqual([
      expect.objectContaining({ variant: "warning", text: en("menu.roomClosed") }),
    ]);
  });

  it("a reconnect while holding a room followed by room:none closes the room once", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    socket.serverDisconnect();
    socket.serverConnect();
    socket.fire("room:none", {});
    expect(useRoom.getState()).toMatchObject({ room: null, closedNotice: "closed" });
    expect(useToasts.getState().items).toEqual([
      expect.objectContaining({ variant: "warning", text: en("menu.roomClosed") }),
    ]);
    expect(sink.onRoomLeft).toHaveBeenCalledTimes(1);
  });

  it("a reconnect followed by room:state keeps the room with no notice", () => {
    const socket = inRoom();
    socket.serverDisconnect();
    socket.serverConnect();
    socket.fire("room:state", { ...ROOM, players: [{ ...ROOM.players[0], ready: true }] });
    expect(useRoom.getState().room?.code).toBe("ABC234");
    expect(useRoom.getState().closedNotice).toBeNull();
    expect(useToasts.getState().items).toEqual([]);
  });

  it("room:none on the first connect with no room changes nothing", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    logIn();
    latest().serverConnect();
    latest().fire("room:none", {});
    expect(useRoom.getState()).toMatchObject({ room: null, closedNotice: null });
    expect(useToasts.getState().items).toEqual([]);
    expect(sink.onRoomLeft).not.toHaveBeenCalled();
  });

  it("roomLeft() clears the room and tells the sink", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    inRoom();
    manager.roomLeft();
    expect(useRoom.getState().room).toBeNull();
    expect(useRoom.getState().closedNotice).toBeNull();
    expect(sink.onRoomLeft).toHaveBeenCalledTimes(1);
  });

  it("a successful roomClient.leave() emits room:leave with {} and leaves through the manager", async () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    const client = createRoomClient(
      () => manager.socket(),
      () => manager.roomLeft(),
    );
    const pending = client.leave();
    const request = socket.lastEmit("room:leave");
    expect(request?.payload).toEqual({});
    request?.ack?.({ ok: true });
    await expect(pending).resolves.toEqual({ ok: true, value: null });
    expect(useRoom.getState().room).toBeNull();
    expect(sink.onRoomLeft).toHaveBeenCalledTimes(1);
  });

  it("a logout resolves a pending request offline and leaves no listener behind", async () => {
    const socket = inRoom();
    const client = createRoomClient(
      () => manager.socket(),
      () => manager.roomLeft(),
    );
    const pending = client.setReady(true);
    useSession.setState({ status: "anonymous", user: null });
    await expect(pending).resolves.toEqual({ ok: false, code: "offline" });
    expect(socket.listenerCount()).toBe(0);
  });
});

describe("connection manager: session events", () => {
  it("session:replaced expires the session once with the replaced notice and disconnects once", () => {
    const socket = inRoom();
    socket.fire("session:replaced", {});
    expect(expire).toHaveBeenCalledTimes(1);
    expect(expire).toHaveBeenCalledWith("replaced");
    expect(useSession.getState()).toMatchObject({ status: "anonymous", notice: "replaced" });
    expect(socket.disconnectCalls).toBe(1);
    expect(socket.listenerCount()).toBe(0);
    expect(useRoom.getState()).toMatchObject({ room: null, status: "idle" });
  });

  it("session:expired expires the session with the expired notice", () => {
    const socket = inRoom();
    socket.fire("session:expired", {});
    expect(expire).toHaveBeenCalledTimes(1);
    expect(useSession.getState()).toMatchObject({ status: "anonymous", notice: "expired" });
    expect(socket.disconnectCalls).toBe(1);
  });

  it("an unauthorized connect error expires the session", () => {
    logIn();
    const socket = latest();
    socket.active = false;
    socket.fire("connect_error", new Error("unauthorized"));
    expect(expire).toHaveBeenCalledTimes(1);
    expect(expire).toHaveBeenCalledWith("expired");
    expect(useSession.getState()).toMatchObject({ status: "anonymous", notice: "expired" });
    expect(socket.disconnectCalls).toBe(1);
  });
});

describe("connection manager: match sink", () => {
  it("forwards match events to the sink", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    const start = { matchId: "m" };
    const result = { score: 1 };
    const saved = { matchId: "m" };
    const events = [{ e: "countdown", n: 3 }];
    socket.fire("match:start", start);
    socket.fire("match:snap", SNAP);
    socket.fire("match:events", events);
    socket.fire("match:end", result);
    socket.fire("match:saved", saved);
    expect(sink.onMatchStart).toHaveBeenCalledWith(start);
    expect(sink.onSnapshot).toHaveBeenCalledWith(SNAP);
    expect(sink.onEvents).toHaveBeenCalledWith(events);
    expect(sink.onMatchEnd).toHaveBeenCalledWith(result);
    expect(sink.onMatchSaved).toHaveBeenCalledWith(saved);
  });

  it("drops match events without a sink", () => {
    const socket = inRoom();
    expect(() => socket.fire("match:snap", SNAP)).not.toThrow();
    const sink = fakeSink();
    manager.setMatchSink(sink);
    manager.setMatchSink(null);
    expect(() => socket.fire("match:snap", SNAP)).not.toThrow();
    expect(sink.onSnapshot).not.toHaveBeenCalled();
  });

  it("tells the sink about connection changes, including a dispose while connected", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    socket.serverDisconnect();
    socket.serverConnect();
    useSession.setState({ status: "anonymous", user: null });
    expect(sink.onConnectionChange.mock.calls).toEqual([[true], [false], [true], [false]]);
    expect(sink.onRoomLeft).toHaveBeenCalledTimes(1);
  });
});
