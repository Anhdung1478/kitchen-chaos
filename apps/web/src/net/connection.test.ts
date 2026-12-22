import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { useLanguage } from "../i18n/language";
import { createT } from "../i18n/translate";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { useToasts } from "../state/toasts";
import {
  ConnectionManager,
  KICK_RETRY_DELAY_MS,
  KICK_WINDOW_MS,
  type MatchSink,
} from "./connection";
import type {
  GameEvent,
  MatchResult,
  MatchSaved,
  MatchStart,
  RoomState,
  Snapshot,
  UserDto,
} from "./protocol";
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
  openStages: [],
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
const MATCH_ID = "33333333-3333-4333-8333-333333333333";
const MATCH_START: MatchStart = {
  matchId: MATCH_ID,
  levelId: "starter-kitchen",
  seed: 42,
  playerCount: 2,
  profile: {
    orderInterval: 22,
    maxActiveOrders: 3,
    recipeWeights: { "fried-rice": 1 },
    deadlineMultiplier: 1,
    starThresholds: [60, 120, 180],
    plateCount: 4,
    bowlCount: 0,
    extraStations: [],
  },
  players: [{ userId: USER_A.id, slot: 0, chefId: "tomato", displayName: "Chef One" }],
  serverTime: 1_765_000_000_000,
  startsAtTick: 180,
  keyframe: { ...SNAP, full: true },
};
const EVENTS: GameEvent[] = [{ e: "countdown", n: 3 }];
const RESULT: MatchResult = {
  matchId: MATCH_ID,
  levelId: "starter-kitchen",
  playerCount: 2,
  score: 134,
  stars: 2,
  starThresholds: [60, 120, 180],
  ordersCompleted: 6,
  ordersFailed: 1,
  tipsTotal: 44,
  bestCombo: 3,
  players: [
    {
      userId: USER_A.id,
      slot: 0,
      chefId: "tomato",
      displayName: "Chef One",
      stats: {
        ordersDelivered: 4,
        itemsChopped: 9,
        itemsCooked: 5,
        dishesWashed: 2,
        itemsThrown: 1,
      },
    },
  ],
};
const SAVED: MatchSaved = {
  matchId: MATCH_ID,
  personalBests: { [USER_A.id]: true },
  openedStages: [],
};
const en = createT("en");
const ORIGINAL_EXPIRE = useSession.getState().expire;

let sockets: FakeSocket[];
let manager: ConnectionManager;
let expire: ReturnType<typeof vi.fn<(reason: "expired" | "replaced") => void>>;
let warn: MockInstance<Console["warn"]>;

function newManager(): ConnectionManager {
  return new ConnectionManager({
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket.asGameSocket();
    },
    setTimeout,
    clearTimeout,
  });
}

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
  vi.useFakeTimers();
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  useLanguage.getState().setLang("en");
  useToasts.setState({ items: [] });
  useRoom.setState({ room: null, status: "idle", closedNotice: null, roomKnown: true });
  useSession.setState({ status: "anonymous", unreachableReason: null, user: null, notice: null });
  expire = vi.fn(ORIGINAL_EXPIRE);
  useSession.setState({ expire });
  sockets = [];
  manager = newManager();
  manager.start();
});
afterEach(() => {
  manager.stop();
  localStorage.clear();
  vi.useRealTimers();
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

  it("tries once more 1 s after the server disconnected us", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    expect(useRoom.getState().status).toBe("reconnecting");
    vi.advanceTimersByTime(KICK_RETRY_DELAY_MS - 1);
    expect(socket.connectCalls).toBe(1);
    vi.advanceTimersByTime(1);
    expect(socket.connectCalls).toBe(2);
    socket.serverConnect();
    expect(useRoom.getState().status).toBe("connected");
  });

  it("schedules the retry through the injected setTimeout", () => {
    manager.stop();
    const delays: number[] = [];
    const queued: (() => void)[] = [];
    const injected = ((fn: () => void, ms: number) => {
      delays.push(ms);
      queued.push(fn);
      return queued.length;
    }) as unknown as typeof setTimeout;
    manager = new ConnectionManager({
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket.asGameSocket();
      },
      setTimeout: injected,
      clearTimeout: vi.fn<typeof clearTimeout>(),
    });
    manager.start();
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    expect(delays).toEqual([KICK_RETRY_DELAY_MS]);
    expect(vi.getTimerCount()).toBe(0);
    queued[0]?.();
    expect(socket.connectCalls).toBe(2);
    expect(delays).toEqual([KICK_RETRY_DELAY_MS, KICK_WINDOW_MS]);
  });

  it("is offline, with no timer left, when the server disconnects again within 10 s", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    vi.advanceTimersByTime(KICK_RETRY_DELAY_MS);
    socket.serverConnect();
    vi.advanceTimersByTime(KICK_WINDOW_MS - 1);
    socket.serverDisconnect("io server disconnect");
    expect(useRoom.getState().status).toBe("offline");
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(socket.connectCalls).toBe(2);
  });

  it("is offline when the retry's handshake is refused for another reason", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    vi.advanceTimersByTime(KICK_RETRY_DELAY_MS);
    socket.active = false;
    socket.fire("connect_error", new Error("forbidden_origin"));
    expect(useRoom.getState().status).toBe("offline");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("expires the session when the retry's handshake is unauthorized", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    vi.advanceTimersByTime(KICK_RETRY_DELAY_MS);
    socket.active = false;
    socket.fire("connect_error", new Error("unauthorized"));
    expect(expire).toHaveBeenCalledWith("expired");
    expect(useSession.getState().status).toBe("anonymous");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retries again after a server disconnect that comes later than 10 s", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    vi.advanceTimersByTime(KICK_RETRY_DELAY_MS);
    socket.serverConnect();
    vi.advanceTimersByTime(KICK_WINDOW_MS);
    socket.serverDisconnect("io server disconnect");
    expect(useRoom.getState().status).toBe("reconnecting");
    vi.advanceTimersByTime(KICK_RETRY_DELAY_MS);
    expect(socket.connectCalls).toBe(3);
  });

  it("a logout during the wait cancels the retry", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    useSession.setState({ status: "anonymous", user: null });
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(KICK_RETRY_DELAY_MS);
    expect(socket.connectCalls).toBe(1);
    expect(useRoom.getState().status).toBe("idle");
  });

  it("stop() during the wait cancels the retry", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.serverDisconnect("io server disconnect");
    manager.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not retry after session:replaced and the server's disconnect", () => {
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.fire("session:replaced", {});
    socket.serverDisconnect("io server disconnect");
    vi.advanceTimersByTime(KICK_WINDOW_MS);
    expect(socket.connectCalls).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not retry a server disconnect that follows a session event, even if the session stayed", () => {
    useSession.setState({ expire: vi.fn() });
    logIn();
    const socket = latest();
    socket.serverConnect();
    socket.fire("session:expired", {});
    socket.serverDisconnect("io server disconnect");
    expect(useRoom.getState().status).toBe("offline");
    expect(vi.getTimerCount()).toBe(0);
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

  it("room:levelChanged tells everybody which stage the room is on now", () => {
    const socket = inRoom();
    socket.fire("room:levelChanged", { levelId: "first-grill" });
    expect(useToasts.getState().items).toEqual([
      expect.objectContaining({
        variant: "info",
        text: en("lobby.levelMoved", { stage: "1-1 First Grill" }),
      }),
    ]);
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

  it("a reconnect while holding a room followed by room:none says once that our place is gone, not that the room closed", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    socket.serverDisconnect();
    socket.serverConnect();
    socket.fire("room:none", {});
    expect(useRoom.getState()).toMatchObject({ room: null, closedNotice: "lost" });
    expect(useToasts.getState().items).toEqual([
      expect.objectContaining({ variant: "warning", text: en("menu.roomLost") }),
    ]);
    expect(sink.onRoomLeft).toHaveBeenCalledTimes(1);
  });

  it("room:none on a connection that is already in the room means the room closed", () => {
    const socket = inRoom();
    socket.fire("room:none", {});
    expect(useRoom.getState()).toMatchObject({ room: null, closedNotice: "closed" });
    expect(useToasts.getState().items).toEqual([
      expect.objectContaining({ variant: "warning", text: en("menu.roomClosed") }),
    ]);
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
    socket.fire("match:start", MATCH_START);
    socket.fire("match:snap", SNAP);
    socket.fire("match:events", EVENTS);
    socket.fire("match:end", RESULT);
    socket.fire("match:saved", SAVED);
    expect(sink.onMatchStart).toHaveBeenCalledWith(MATCH_START);
    expect(sink.onSnapshot).toHaveBeenCalledWith(SNAP);
    expect(sink.onEvents).toHaveBeenCalledWith(EVENTS);
    expect(sink.onMatchEnd).toHaveBeenCalledWith(RESULT);
    expect(sink.onMatchSaved).toHaveBeenCalledWith(SAVED);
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

describe("connection manager: roomKnown", () => {
  it("is false from open until room:state, and again on every reconnect", () => {
    expect(useRoom.getState().roomKnown).toBe(true);
    logIn();
    const socket = latest();
    expect(useRoom.getState().roomKnown).toBe(false);
    socket.serverConnect();
    expect(useRoom.getState().roomKnown).toBe(false);
    socket.fire("room:state", ROOM);
    expect(useRoom.getState().roomKnown).toBe(true);
    socket.serverDisconnect();
    socket.serverConnect();
    expect(useRoom.getState().roomKnown).toBe(false);
    socket.fire("room:state", ROOM);
    expect(useRoom.getState().roomKnown).toBe(true);
  });

  it("is true after room:none, with the room already cleared", () => {
    const socket = inRoom();
    socket.serverDisconnect();
    socket.serverConnect();
    const seen: [boolean, RoomState | null][] = [];
    const unsubscribe = useRoom.subscribe((s) => seen.push([s.roomKnown, s.room]));
    socket.fire("room:none", {});
    unsubscribe();
    expect(useRoom.getState()).toMatchObject({ roomKnown: true, room: null });
    expect(seen.some(([known, room]) => known && room !== null)).toBe(false);
  });

  it("is true again when the socket is disposed", () => {
    logIn();
    useSession.setState({ status: "anonymous", user: null });
    expect(useRoom.getState().roomKnown).toBe(true);
  });
});

describe("connection manager: payload checks", () => {
  it("drops a malformed room:state without throwing and reports it once", () => {
    const socket = inRoom();
    expect(() => socket.fire("room:state", { ...ROOM, code: "nope" })).not.toThrow();
    expect(() => socket.fire("room:state", undefined)).not.toThrow();
    expect(useRoom.getState().room).toEqual(ROOM);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("room:state");
  });

  it("drops an undefined room:closed without throwing", () => {
    const socket = inRoom();
    expect(() => socket.fire("room:closed", undefined)).not.toThrow();
    expect(useRoom.getState()).toMatchObject({ room: ROOM, closedNotice: null });
    expect(useToasts.getState().items).toEqual([]);
  });

  it("reports once per event name", () => {
    const socket = inRoom();
    socket.fire("room:closed", { reason: "" });
    socket.fire("room:closed", null);
    socket.fire("match:end", { score: 1 });
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("drops malformed room:none and session events", () => {
    const socket = inRoom();
    socket.serverDisconnect();
    socket.serverConnect();
    socket.fire("room:none", null);
    socket.fire("session:replaced", "x");
    socket.fire("session:expired", undefined);
    expect(useRoom.getState().room).toEqual(ROOM);
    expect(expire).not.toHaveBeenCalled();
  });

  it("drops malformed match events but passes snapshots through unchecked", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    socket.fire("match:start", { matchId: "m" });
    socket.fire("match:events", [{ e: "nope" }]);
    socket.fire("match:end", undefined);
    socket.fire("match:saved", {});
    const odd = { tick: 1 };
    socket.fire("match:snap", odd);
    expect(sink.onMatchStart).not.toHaveBeenCalled();
    expect(sink.onEvents).not.toHaveBeenCalled();
    expect(sink.onMatchEnd).not.toHaveBeenCalled();
    expect(sink.onMatchSaved).not.toHaveBeenCalled();
    expect(sink.onSnapshot).toHaveBeenCalledWith(odd);
  });
});

describe("connection manager: more life-cycle", () => {
  it("keeps the socket when an authenticated session goes back to checking", () => {
    logIn();
    latest().serverConnect();
    useSession.setState({ status: "checking" });
    expect(sockets).toHaveLength(1);
    expect(latest().disconnectCalls).toBe(0);
    expect(manager.socket()).not.toBeNull();
  });

  it("opens a new socket when an unreachable session becomes authenticated", () => {
    useSession.setState({ status: "unreachable", unreachableReason: "network" });
    expect(sockets).toHaveLength(0);
    logIn();
    expect(sockets).toHaveLength(1);
    expect(latest().connectCalls).toBe(1);
  });

  it("clears the closed notice on dispose", () => {
    const socket = inRoom();
    socket.fire("room:closed", { reason: "idle" });
    expect(useRoom.getState().closedNotice).toBe("idle");
    useSession.setState({ status: "anonymous", user: null });
    expect(useRoom.getState().closedNotice).toBeNull();
  });

  it("session:replaced with a sink tells it the room is left and the connection is down", () => {
    const sink = fakeSink();
    manager.setMatchSink(sink);
    const socket = inRoom();
    socket.fire("session:replaced", {});
    expect(sink.onRoomLeft).toHaveBeenCalledTimes(1);
    expect(sink.onConnectionChange.mock.calls).toEqual([[true], [false]]);
  });

  it("has the same listeners on the socket before and after a reconnect", () => {
    const socket = inRoom();
    const before = socket.listenerCount();
    socket.serverDisconnect();
    socket.serverConnect();
    expect(socket.listenerCount()).toBe(before);
    expect(before).toBeGreaterThan(0);
  });
});
