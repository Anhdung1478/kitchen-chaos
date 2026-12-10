import { describe, expect, it } from "vitest";
import { RoomStateSchema, SOCKET_ERROR_CODES, type RoomPhase, type RoomState } from "@kc/shared";
import { LIMITS } from "../config/limits";
import { Room, type RoomErrorCode, type RoomMember, type RoomOutcome } from "./Room";

// ---------------------------------------------------------------- fixtures

const USER_IDS = [
  "3f6b1c2e-8a4d-4c7e-9b1f-2d3e4f5a6b70",
  "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9",
  "0d9c8b7a-6f5e-4d3c-b2a1-0f9e8d7c6b5a",
  "7c2e4a6b-1d3f-4b5a-9e7c-8d6f4b2a0c1e",
  "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  "2a4c6e8b-0d1f-4e3a-a5c7-9b1d3f5a7c9e",
  "c3d5e7f9-1a2b-4c4d-b6e8-f0a1b2c3d4e5",
] as const;
const MATCH_ID = "e4f5a6b7-c8d9-4e0f-9a1b-2c3d4e5f6a7b";
const MATCH_ID_2 = "f1e2d3c4-b5a6-4978-8a9b-0c1d2e3f4a5b";
const CHEFS = ["tomato", "basil", "blueberry", "mango", "taro", "peach"];
const LEVELS = ["starter-kitchen", "night-market", "floating-restaurant"];
const isChef = (id: string): boolean => CHEFS.includes(id);
const isLevel = (id: string): boolean => LEVELS.includes(id);
const T0 = 1_000;
const T = 5_000;

function uid(i: number): string {
  const id = USER_IDS[i];
  if (id === undefined) throw new Error(`no user ${i}`);
  return id;
}

function member(i: number): RoomMember {
  return { userId: uid(i), displayName: `Chef ${i}`, chefId: CHEFS[i % CHEFS.length] ?? "tomato" };
}

const STRANGER = uid(7);

function expectOk<T>(outcome: RoomOutcome<T>): T {
  if (!outcome.ok) throw new Error(`expected ok, got ${outcome.code}`);
  return outcome.value;
}

function codeOf(outcome: RoomOutcome<unknown>): RoomErrorCode | "ok" {
  return outcome.ok ? "ok" : outcome.code;
}

/** A lobby with players 0..count-1; player 0 is the host. */
function makeRoom(count: number, now = T0): Room {
  const room = new Room({ code: "ABC234", host: member(0), levelId: "starter-kitchen", now });
  for (let i = 1; i < count; i++) expectOk(room.addPlayer(member(i), now));
  return room;
}

function readyAll(room: Room): void {
  for (const p of room.players()) expectOk(room.setReady(p.userId, true, T));
}

/** Drives a lobby room through a real start into `phase`. */
function toPhase(room: Room, phase: RoomPhase): void {
  if (phase === "lobby") return;
  readyAll(room);
  expectOk(room.checkStart(room.hostUserId));
  room.beginMatch(MATCH_ID, T);
  if (phase === "countdown") return;
  room.markPlaying();
  if (phase === "playing") return;
  room.markResults(T);
}

function roomIn(phase: RoomPhase, count = 2): Room {
  const room = makeRoom(count);
  toPhase(room, phase);
  return room;
}

// ---------------------------------------------------------------- creation and slots

describe("a new room", () => {
  it("is a lobby with the creator in slot 0 as host, connected and not ready", () => {
    const room = makeRoom(1);
    expect(room.code).toBe("ABC234");
    expect(room.phase).toBe("lobby");
    expect(room.hostUserId).toBe(uid(0));
    expect(room.levelId).toBe("starter-kitchen");
    expect(room.matchId).toBeNull();
    expect(room.lastActivityAt).toBe(T0);
    expect(room.players()).toEqual([
      { ...member(0), slot: 0, ready: false, connected: true, disconnectedAt: null },
    ]);
  });
});

describe("addPlayer", () => {
  it("gives joiners slots 1, 2, 3 and refuses the 5th with room_full", () => {
    const room = makeRoom(1);
    expect(expectOk(room.addPlayer(member(1), T)).slot).toBe(1);
    expect(expectOk(room.addPlayer(member(2), T)).slot).toBe(2);
    expect(expectOk(room.addPlayer(member(3), T)).slot).toBe(3);
    expect(room.addPlayer(member(4), T)).toEqual({ ok: false, code: "room_full" });
    expect(room.players()).toHaveLength(LIMITS.roomCapacity);
  });

  it("returns the new player connected, not ready, with the member's fields", () => {
    const room = makeRoom(1);
    expect(expectOk(room.addPlayer(member(1), T))).toEqual({
      ...member(1),
      slot: 1,
      ready: false,
      connected: true,
      disconnectedAt: null,
    });
  });

  it("reuses the lowest free slot after slot 1 leaves", () => {
    const room = makeRoom(3);
    expectOk(room.removePlayer(uid(1), T));
    expect(expectOk(room.addPlayer(member(3), T)).slot).toBe(1);
    expect(room.players().map((p) => p.slot)).toEqual([0, 1, 2]);
  });

  it.each(["countdown", "playing", "results"] as const)(
    "refuses a join in %s with match_in_progress",
    (phase) => {
      const room = roomIn(phase);
      expect(room.addPlayer(member(5), T)).toEqual({ ok: false, code: "match_in_progress" });
      expect(room.player(uid(5))).toBeUndefined();
    },
  );

  it("refuses a member who joins again with already_in_room and never gives a second slot", () => {
    const room = makeRoom(2);
    expect(room.addPlayer(member(1), T)).toEqual({ ok: false, code: "already_in_room" });
    expect(room.addPlayer(member(0), T)).toEqual({ ok: false, code: "already_in_room" });
    expect(room.players()).toHaveLength(2);
  });
});

// ---------------------------------------------------------------- leaving and host rules

describe("removePlayer", () => {
  it("refuses a non-member with not_in_room", () => {
    expect(makeRoom(2).removePlayer(STRANGER, T)).toEqual({ ok: false, code: "not_in_room" });
  });

  it("frees the slot; a non-host leaving does not change the host", () => {
    const room = makeRoom(3);
    expect(expectOk(room.removePlayer(uid(1), T))).toEqual({
      slot: 1,
      newHostUserId: null,
      empty: false,
    });
    expect(room.player(uid(1))).toBeUndefined();
    expect(room.hostUserId).toBe(uid(0));
  });

  it("promotes the lowest connected slot when the host leaves (slot 1 disconnected, slot 2 connected)", () => {
    const room = makeRoom(3);
    room.setConnected(uid(1), false, T);
    expect(expectOk(room.removePlayer(uid(0), T))).toEqual({
      slot: 0,
      newHostUserId: uid(2),
      empty: false,
    });
    expect(room.hostUserId).toBe(uid(2));
  });

  it("promotes the lowest slot when nobody else is connected", () => {
    const room = makeRoom(3);
    room.setConnected(uid(1), false, T);
    room.setConnected(uid(2), false, T);
    expect(expectOk(room.removePlayer(uid(0), T)).newHostUserId).toBe(uid(1));
    expect(room.hostUserId).toBe(uid(1));
  });

  it("passes the host at once during a match", () => {
    const room = roomIn("playing", 3);
    expect(expectOk(room.removePlayer(uid(0), T)).newHostUserId).toBe(uid(1));
    expect(room.hostUserId).toBe(uid(1));
    expect(room.phase).toBe("playing");
  });

  it("reports empty when the last player leaves", () => {
    const room = makeRoom(1);
    expect(expectOk(room.removePlayer(uid(0), T))).toEqual({
      slot: 0,
      newHostUserId: null,
      empty: true,
    });
    expect(room.players()).toEqual([]);
  });
});

describe("migrateHost", () => {
  it("makes the connected player with the lowest slot host and returns their id", () => {
    const room = makeRoom(3);
    room.setConnected(uid(0), false, T);
    room.setConnected(uid(1), false, T);
    expect(room.migrateHost()).toBe(uid(2));
    expect(room.hostUserId).toBe(uid(2));
  });

  it("returns null and keeps the host when nobody is connected", () => {
    const room = makeRoom(2);
    room.setConnected(uid(0), false, T);
    room.setConnected(uid(1), false, T);
    expect(room.migrateHost()).toBeNull();
    expect(room.hostUserId).toBe(uid(0));
  });
});

describe("setConnected", () => {
  it("false records disconnectedAt; true clears it; phase and slots do not change", () => {
    const room = roomIn("playing", 2);
    room.setConnected(uid(1), false, 7_000);
    expect(room.player(uid(1))).toMatchObject({ slot: 1, connected: false, disconnectedAt: 7_000 });
    expect(room.connectedPlayers().map((p) => p.userId)).toEqual([uid(0)]);
    room.setConnected(uid(1), true, 8_000);
    expect(room.player(uid(1))).toMatchObject({ slot: 1, connected: true, disconnectedAt: null });
    expect(room.phase).toBe("playing");
  });

  it("ignores a non-member", () => {
    const room = makeRoom(2);
    const before = room.toState();
    room.setConnected(STRANGER, false, T);
    expect(room.toState()).toEqual(before);
    expect(room.lastActivityAt).toBe(T0);
  });
});

// ---------------------------------------------------------------- lobby actions

describe("setReady", () => {
  it("sets the flag in the lobby", () => {
    const room = makeRoom(2);
    expectOk(room.setReady(uid(1), true, T));
    expect(room.player(uid(1))?.ready).toBe(true);
    expectOk(room.setReady(uid(1), false, T));
    expect(room.player(uid(1))?.ready).toBe(false);
  });

  it("is lobby only", () => {
    expect(roomIn("results").setReady(uid(1), true, T)).toEqual({ ok: false, code: "wrong_phase" });
  });
});

describe("setChef", () => {
  it("changes the chef and keeps ready flags", () => {
    const room = makeRoom(2);
    readyAll(room);
    expectOk(room.setChef(uid(1), "peach", isChef, T));
    expect(room.player(uid(1))).toMatchObject({ chefId: "peach", ready: true });
  });

  it("refuses an unknown chef with invalid_chef", () => {
    const room = makeRoom(2);
    expect(room.setChef(uid(1), "banana", isChef, T)).toEqual({ ok: false, code: "invalid_chef" });
    expect(room.player(uid(1))?.chefId).toBe(member(1).chefId);
  });

  it("refuses in playing with wrong_phase", () => {
    expect(roomIn("playing").setChef(uid(1), "peach", isChef, T)).toEqual({
      ok: false,
      code: "wrong_phase",
    });
  });

  it("refuses a non-member with not_in_room", () => {
    expect(makeRoom(2).setChef(STRANGER, "peach", isChef, T)).toEqual({
      ok: false,
      code: "not_in_room",
    });
  });
});

describe("setLevel", () => {
  it("refuses a non-host with not_host", () => {
    expect(makeRoom(2).setLevel(uid(1), "night-market", isLevel, T)).toEqual({
      ok: false,
      code: "not_host",
    });
  });

  it("refuses an unknown level with invalid_level", () => {
    const room = makeRoom(2);
    expect(room.setLevel(uid(0), "moon-base", isLevel, T)).toEqual({
      ok: false,
      code: "invalid_level",
    });
    expect(room.levelId).toBe("starter-kitchen");
  });

  it("sets a valid level and clears every ready flag", () => {
    const room = makeRoom(3);
    readyAll(room);
    expectOk(room.setLevel(uid(0), "night-market", isLevel, T));
    expect(room.levelId).toBe("night-market");
    expect(room.players().map((p) => p.ready)).toEqual([false, false, false]);
  });
});

// ---------------------------------------------------------------- start

describe("checkStart and beginMatch", () => {
  it("refuses one player with not_enough_players", () => {
    const room = makeRoom(1);
    readyAll(room);
    expect(room.checkStart(uid(0))).toEqual({ ok: false, code: "not_enough_players" });
  });

  it("refuses two players where one is not ready with players_not_ready", () => {
    const room = makeRoom(2);
    expectOk(room.setReady(uid(0), true, T));
    expect(room.checkStart(uid(0))).toEqual({ ok: false, code: "players_not_ready" });
  });

  it("refuses a non-host with not_host", () => {
    const room = makeRoom(2);
    readyAll(room);
    expect(room.checkStart(uid(1))).toEqual({ ok: false, code: "not_host" });
  });

  it("accepts when every connected player is ready", () => {
    const room = makeRoom(2);
    readyAll(room);
    expect(room.checkStart(uid(0))).toEqual({ ok: true, value: undefined });
  });

  it("refuses outside the lobby with wrong_phase", () => {
    expect(roomIn("countdown").checkStart(uid(0))).toEqual({ ok: false, code: "wrong_phase" });
  });

  it("counts only connected players towards the minimum", () => {
    const room = makeRoom(2);
    readyAll(room);
    room.setConnected(uid(1), false, T);
    expect(room.checkStart(uid(0))).toEqual({ ok: false, code: "not_enough_players" });
  });

  it("is not blocked by a disconnected unready player, whom beginMatch removes", () => {
    const room = makeRoom(3);
    expectOk(room.setReady(uid(0), true, T));
    expectOk(room.setReady(uid(1), true, T));
    room.setConnected(uid(2), false, T);
    expectOk(room.checkStart(uid(0)));
    expect(room.beginMatch(MATCH_ID, 9_000)).toEqual({ removedUserIds: [uid(2)] });
    expect(room.players().map((p) => p.userId)).toEqual([uid(0), uid(1)]);
    expect(room.phase).toBe("countdown");
    expect(room.matchId).toBe(MATCH_ID);
    expect(room.lastActivityAt).toBe(9_000);
  });

  it("beginMatch clears ready flags, since readiness only means something in the lobby", () => {
    const room = roomIn("countdown", 2);
    expect(room.players().map((p) => p.ready)).toEqual([false, false]);
  });

  it("beginMatch passes the host on when it removes a disconnected host", () => {
    const room = makeRoom(3);
    room.setConnected(uid(0), false, T);
    expect(room.beginMatch(MATCH_ID, T).removedUserIds).toEqual([uid(0)]);
    expect(room.hostUserId).toBe(uid(1));
  });

  it("markPlaying and markResults move countdown → playing → results and keep the match id", () => {
    const room = roomIn("countdown");
    room.markPlaying();
    expect(room.phase).toBe("playing");
    room.markResults(8_000);
    expect(room.phase).toBe("results");
    expect(room.matchId).toBe(MATCH_ID);
    expect(room.lastActivityAt).toBe(8_000);
  });
});

// ---------------------------------------------------------------- results

describe("results phase", () => {
  it("checkRestart outside results → wrong_phase", () => {
    expect(roomIn("playing").checkRestart(uid(0))).toEqual({ ok: false, code: "wrong_phase" });
  });

  it("checkRestart by a non-host in results → not_host", () => {
    expect(roomIn("results").checkRestart(uid(1))).toEqual({ ok: false, code: "not_host" });
  });

  it("checkRestart with one connected player → not_enough_players", () => {
    const room = roomIn("results", 2);
    room.setConnected(uid(1), false, T);
    expect(room.checkRestart(uid(0))).toEqual({ ok: false, code: "not_enough_players" });
  });

  it("a restart begins a new match and removes still-disconnected players", () => {
    const room = roomIn("results", 3);
    room.setConnected(uid(2), false, T);
    expectOk(room.checkRestart(uid(0)));
    expect(room.beginMatch(MATCH_ID_2, T).removedUserIds).toEqual([uid(2)]);
    expect(room.phase).toBe("countdown");
    expect(room.matchId).toBe(MATCH_ID_2);
  });

  it("checkBackToLobby by a non-host → not_host; outside results → wrong_phase", () => {
    expect(roomIn("results").checkBackToLobby(uid(1))).toEqual({ ok: false, code: "not_host" });
    expect(roomIn("lobby").checkBackToLobby(uid(0))).toEqual({ ok: false, code: "wrong_phase" });
  });

  it("backToLobby passes the host on when it removes a disconnected host", () => {
    const room = roomIn("results", 3);
    room.setConnected(uid(0), false, T);
    room.setConnected(uid(1), false, T);
    expect(room.backToLobby(T).removedUserIds).toEqual([uid(0), uid(1)]);
    expect(room.hostUserId).toBe(uid(2));
  });

  it("backToLobby removes disconnected players, clears ready, clears matchId and returns to the lobby", () => {
    const room = roomIn("results", 3);
    room.setConnected(uid(1), false, T);
    expectOk(room.checkBackToLobby(uid(0)));
    expect(room.backToLobby(9_000)).toEqual({ removedUserIds: [uid(1)] });
    expect(room.phase).toBe("lobby");
    expect(room.matchId).toBeNull();
    expect(room.players().map((p) => [p.userId, p.ready])).toEqual([
      [uid(0), false],
      [uid(2), false],
    ]);
    expect(room.lastActivityAt).toBe(9_000);
  });
});

// ---------------------------------------------------------------- activity and state

describe("lastActivityAt", () => {
  it("moves on every successful mutating call that takes now, and not on a refusal", () => {
    const room = makeRoom(2);
    expectOk(room.setReady(uid(1), true, 2_000));
    expect(room.lastActivityAt).toBe(2_000);
    expect(room.setChef(uid(1), "banana", isChef, 3_000).ok).toBe(false);
    expect(room.lastActivityAt).toBe(2_000);
    expectOk(room.setChef(uid(1), "peach", isChef, 4_000));
    expectOk(room.setLevel(uid(0), "night-market", isLevel, 5_000));
    expect(room.lastActivityAt).toBe(5_000);
    room.setConnected(uid(1), false, 6_000);
    expect(room.lastActivityAt).toBe(6_000);
    expectOk(room.addPlayer(member(2), 7_000));
    expectOk(room.removePlayer(uid(2), 8_000));
    expect(room.lastActivityAt).toBe(8_000);
    room.checkStart(uid(0));
    expect(room.lastActivityAt).toBe(8_000);
  });
});

describe("toState", () => {
  it("returns exactly the RoomState of a 3-player room, which the shared schema accepts", () => {
    const room = makeRoom(3);
    expectOk(room.setReady(uid(1), true, T));
    room.setConnected(uid(2), false, T);
    const expected: RoomState = {
      code: "ABC234",
      phase: "lobby",
      hostUserId: uid(0),
      levelId: "starter-kitchen",
      players: [
        {
          userId: uid(0),
          slot: 0,
          displayName: "Chef 0",
          chefId: "tomato",
          ready: false,
          connected: true,
        },
        {
          userId: uid(1),
          slot: 1,
          displayName: "Chef 1",
          chefId: "basil",
          ready: true,
          connected: true,
        },
        {
          userId: uid(2),
          slot: 2,
          displayName: "Chef 2",
          chefId: "blueberry",
          ready: false,
          connected: false,
        },
      ],
      matchId: null,
    };
    expect(room.toState()).toStrictEqual(expected);
    expect(RoomStateSchema.parse(room.toState())).toEqual(expected);
  });

  it("carries the match id during a match and orders players by slot", () => {
    const room = makeRoom(3);
    expectOk(room.removePlayer(uid(1), T));
    expectOk(room.addPlayer(member(4), T));
    toPhase(room, "playing");
    const state = RoomStateSchema.parse(room.toState());
    expect(state.matchId).toBe(MATCH_ID);
    expect(state.players.map((p) => [p.slot, p.userId])).toEqual([
      [0, uid(0)],
      [1, uid(4)],
      [2, uid(2)],
    ]);
  });

  it("is a copy: mutating it does not change the room", () => {
    const room = makeRoom(2);
    const state = room.toState();
    state.players.pop();
    const first = room.players()[0];
    if (first) first.ready = true;
    expect(room.toState().players).toHaveLength(2);
    expect(room.player(uid(0))?.ready).toBe(false);
  });
});

// ---------------------------------------------------------------- error precedence

describe("error precedence: not_in_room, not_host, wrong_phase, then the action's own codes", () => {
  it("not_in_room before not_host (setLevel by a stranger)", () => {
    expect(makeRoom(2).setLevel(STRANGER, "night-market", isLevel, T)).toEqual({
      ok: false,
      code: "not_in_room",
    });
  });

  it("not_in_room before wrong_phase (setReady by a stranger during playing)", () => {
    expect(roomIn("playing").setReady(STRANGER, true, T)).toEqual({
      ok: false,
      code: "not_in_room",
    });
  });

  it("not_in_room before the action's own code (setChef 'banana' by a stranger)", () => {
    expect(makeRoom(2).setChef(STRANGER, "banana", isChef, T)).toEqual({
      ok: false,
      code: "not_in_room",
    });
  });

  it("not_host before wrong_phase (setLevel and checkStart by a non-host during playing, checkRestart by a non-host in the lobby)", () => {
    const playing = roomIn("playing");
    expect(codeOf(playing.setLevel(uid(1), "night-market", isLevel, T))).toBe("not_host");
    expect(codeOf(playing.checkStart(uid(1)))).toBe("not_host");
    expect(codeOf(makeRoom(2).checkRestart(uid(1)))).toBe("not_host");
    expect(codeOf(makeRoom(2).checkBackToLobby(uid(1)))).toBe("not_host");
  });

  it("not_host before the action's own code (non-host setLevel 'moon-base', non-host checkStart with nobody ready)", () => {
    const room = makeRoom(2);
    expect(codeOf(room.setLevel(uid(1), "moon-base", isLevel, T))).toBe("not_host");
    expect(codeOf(room.checkStart(uid(1)))).toBe("not_host");
  });

  it("wrong_phase before the action's own code", () => {
    expect(codeOf(roomIn("playing").setChef(uid(1), "banana", isChef, T))).toBe("wrong_phase");
    expect(codeOf(roomIn("results").setLevel(uid(0), "moon-base", isLevel, T))).toBe("wrong_phase");
    const lone = makeRoom(1);
    expect(codeOf(lone.checkRestart(uid(0)))).toBe("wrong_phase");
    const countdown = roomIn("countdown", 2);
    countdown.setConnected(uid(1), false, T);
    expect(codeOf(countdown.checkStart(uid(0)))).toBe("wrong_phase");
  });

  it("not_enough_players before players_not_ready (one connected, unready player)", () => {
    const room = makeRoom(2);
    room.setConnected(uid(1), false, T);
    expect(codeOf(room.checkStart(uid(0)))).toBe("not_enough_players");
  });

  it("addPlayer: already_in_room before match_in_progress", () => {
    expect(codeOf(roomIn("playing").addPlayer(member(1), T))).toBe("already_in_room");
  });

  it("addPlayer: already_in_room before room_full", () => {
    expect(codeOf(makeRoom(4).addPlayer(member(2), T))).toBe("already_in_room");
  });

  it("addPlayer: match_in_progress before room_full", () => {
    expect(codeOf(roomIn("playing", 4).addPlayer(member(5), T))).toBe("match_in_progress");
  });
});

// ---------------------------------------------------------------- the phase table

const B = uid(1);
const OPS = {
  addPlayer: (r: Room) => codeOf(r.addPlayer(member(2), T)),
  removePlayer: (r: Room) => codeOf(r.removePlayer(B, T)),
  setReady: (r: Room) => codeOf(r.setReady(B, true, T)),
  setChef: (r: Room) => codeOf(r.setChef(B, "mango", isChef, T)),
  setLevel: (r: Room) => codeOf(r.setLevel(uid(0), "night-market", isLevel, T)),
  checkStart: (r: Room) => codeOf(r.checkStart(uid(0))),
  checkRestart: (r: Room) => codeOf(r.checkRestart(uid(0))),
  checkBackToLobby: (r: Room) => codeOf(r.checkBackToLobby(uid(0))),
  beginMatch: (r: Room) => attempt(() => r.beginMatch(MATCH_ID_2, T)),
  markPlaying: (r: Room) => attempt(() => r.markPlaying()),
  markResults: (r: Room) => attempt(() => r.markResults(T)),
  backToLobby: (r: Room) => attempt(() => r.backToLobby(T)),
  setConnected: (r: Room) => attempt(() => r.setConnected(B, false, T)),
  migrateHost: (r: Room) => attempt(() => r.migrateHost()),
} satisfies Record<string, (r: Room) => string>;
type OpName = keyof typeof OPS;

function attempt(run: () => unknown): string {
  try {
    run();
    return "ok";
  } catch {
    return "throws";
  }
}

/** For every phase and operation: the outcome and the phase afterwards. */
const TABLE: Record<RoomPhase, Record<OpName, string>> = {
  lobby: {
    addPlayer: "ok @lobby",
    removePlayer: "ok @lobby",
    setReady: "ok @lobby",
    setChef: "ok @lobby",
    setLevel: "ok @lobby",
    checkStart: "ok @lobby",
    checkRestart: "wrong_phase @lobby",
    checkBackToLobby: "wrong_phase @lobby",
    beginMatch: "ok @countdown",
    markPlaying: "throws @lobby",
    markResults: "throws @lobby",
    backToLobby: "throws @lobby",
    setConnected: "ok @lobby",
    migrateHost: "ok @lobby",
  },
  countdown: {
    addPlayer: "match_in_progress @countdown",
    removePlayer: "ok @countdown",
    setReady: "wrong_phase @countdown",
    setChef: "wrong_phase @countdown",
    setLevel: "wrong_phase @countdown",
    checkStart: "wrong_phase @countdown",
    checkRestart: "wrong_phase @countdown",
    checkBackToLobby: "wrong_phase @countdown",
    beginMatch: "throws @countdown",
    markPlaying: "ok @playing",
    markResults: "throws @countdown",
    backToLobby: "throws @countdown",
    setConnected: "ok @countdown",
    migrateHost: "ok @countdown",
  },
  playing: {
    addPlayer: "match_in_progress @playing",
    removePlayer: "ok @playing",
    setReady: "wrong_phase @playing",
    setChef: "wrong_phase @playing",
    setLevel: "wrong_phase @playing",
    checkStart: "wrong_phase @playing",
    checkRestart: "wrong_phase @playing",
    checkBackToLobby: "wrong_phase @playing",
    beginMatch: "throws @playing",
    markPlaying: "throws @playing",
    markResults: "ok @results",
    backToLobby: "throws @playing",
    setConnected: "ok @playing",
    migrateHost: "ok @playing",
  },
  results: {
    addPlayer: "match_in_progress @results",
    removePlayer: "ok @results",
    setReady: "wrong_phase @results",
    setChef: "wrong_phase @results",
    setLevel: "wrong_phase @results",
    checkStart: "wrong_phase @results",
    checkRestart: "ok @results",
    checkBackToLobby: "ok @results",
    beginMatch: "ok @countdown",
    markPlaying: "throws @results",
    markResults: "throws @results",
    backToLobby: "ok @lobby",
    setConnected: "ok @results",
    migrateHost: "ok @results",
  },
};

const TABLE_ROWS = (Object.keys(TABLE) as RoomPhase[]).flatMap((phase) =>
  (Object.keys(OPS) as OpName[]).map((op) => ({ phase, op, expected: TABLE[phase][op] })),
);

describe("phase table", () => {
  it.each(TABLE_ROWS)("$phase · $op → $expected", ({ phase, op, expected }) => {
    const room = roomIn(phase, 2);
    if (phase === "lobby") readyAll(room);
    const before = room.toState();
    const result = OPS[op](room);
    expect(`${result} @${room.phase}`).toBe(expected);
    // A refused or throwing call leaves the room exactly as it was.
    if (result !== "ok") expect(room.toState()).toEqual(before);
  });
});

// ---------------------------------------------------------------- randomised invariants

/** mulberry32: a small seeded PRNG for reproducible fuzzing. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOT_ROOM_CODES: readonly string[] = ["unauthorized", "invalid_payload", "rate_limited"];

function checkInvariants(room: Room, context: string): void {
  const players = room.players();
  const slots = players.map((p) => p.slot);
  const ids = players.map((p) => p.userId);
  expect(players.length, context).toBeLessThanOrEqual(LIMITS.roomCapacity);
  expect(new Set(slots).size, context).toBe(slots.length);
  expect(new Set(ids).size, context).toBe(ids.length);
  for (const slot of slots) {
    expect(slot, context).toBeGreaterThanOrEqual(0);
    expect(slot, context).toBeLessThan(LIMITS.roomCapacity);
  }
  expect(slots, context).toEqual([...slots].sort((a, b) => a - b));
  for (const p of players) {
    expect(p.disconnectedAt === null, context).toBe(p.connected);
  }
  if (room.phase !== "lobby") {
    expect(
      players.every((p) => !p.ready),
      context,
    ).toBe(true);
  }
  expect(room.matchId === null, context).toBe(room.phase === "lobby");
  if (players.length > 0) {
    expect(
      players.filter((p) => p.userId === room.hostUserId),
      context,
    ).toHaveLength(1);
    const parsed = RoomStateSchema.safeParse(room.toState());
    expect(parsed.success, `${context}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
  }
}

function checkOutcome(outcome: RoomOutcome<unknown>, context: string): void {
  if (outcome.ok) return;
  expect(SOCKET_ERROR_CODES as readonly string[], context).toContain(outcome.code);
  expect(NOT_ROOM_CODES, context).not.toContain(outcome.code);
}

describe("randomised operations", () => {
  const seenCodes = new Set<string>();
  const seenPhases = new Set<RoomPhase>();
  const SEEDS = Array.from({ length: 30 }, (_, i) => 0x5eed + i * 7919);
  const STEPS = 400;
  const POOL = 6;

  it.each(SEEDS)("keep every invariant (seed %i)", (seed) => {
    const rand = seeded(seed);
    const pick = <T>(items: readonly T[]): T => {
      const item = items[Math.floor(rand() * items.length)];
      if (item === undefined) throw new Error("empty pick");
      return item;
    };
    const fakeUuid = (): string => {
      const hex = (n: number) =>
        Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join("");
      return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
    };
    const fresh = (now: number) =>
      new Room({
        code: "K7MPQ2",
        host: member(Math.floor(rand() * POOL)),
        levelId: "starter-kitchen",
        now,
      });

    let now = 0;
    let room = fresh(now);
    const ops = [
      "add",
      "remove",
      "ready",
      "chef",
      "level",
      "start",
      "restart",
      "back",
      "advance",
      "connect",
      "migrate",
    ] as const;

    for (let step = 0; step < STEPS; step++) {
      now += 1 + Math.floor(rand() * 1000);
      const op = pick(ops);
      const user = Math.floor(rand() * POOL);
      const id = uid(user);
      const context = `seed ${seed} step ${step} ${op} by ${user} in ${room.phase}`;
      const before = JSON.stringify(room.toState());
      let outcome: RoomOutcome<unknown> | null = null;

      switch (op) {
        case "add": {
          // Reference model: the expected outcome from the brief's rules.
          const taken = new Set<number>(room.players().map((p) => p.slot));
          const lowestFree = [0, 1, 2, 3].find((s) => !taken.has(s));
          const expected =
            room.player(id) !== undefined
              ? "already_in_room"
              : room.phase !== "lobby"
                ? "match_in_progress"
                : lowestFree === undefined
                  ? "room_full"
                  : "ok";
          const res = room.addPlayer(member(user), now);
          outcome = res;
          expect(codeOf(res), context).toBe(expected);
          if (res.ok) expect(res.value.slot, context).toBe(lowestFree);
          break;
        }
        case "remove": {
          const wasHost = room.hostUserId === id;
          const others = room.players().filter((p) => p.userId !== id);
          const heir = (others.find((p) => p.connected) ?? others[0])?.userId ?? null;
          const res = room.removePlayer(id, now);
          outcome = res;
          if (res.ok) {
            expect(room.player(id), context).toBeUndefined();
            expect(res.value.empty, context).toBe(room.players().length === 0);
            expect(res.value.newHostUserId, context).toBe(wasHost ? heir : null);
            if (res.value.newHostUserId !== null) {
              expect(room.hostUserId, context).toBe(res.value.newHostUserId);
            }
          }
          break;
        }
        case "ready":
          outcome = room.setReady(id, rand() < 0.7, now);
          break;
        case "chef":
          outcome = room.setChef(id, pick([...CHEFS, "banana"]), isChef, now);
          break;
        case "level":
          outcome = room.setLevel(id, pick([...LEVELS, "moon-base"]), isLevel, now);
          break;
        case "start":
        case "restart": {
          outcome = op === "start" ? room.checkStart(id) : room.checkRestart(id);
          expect(JSON.stringify(room.toState()), context).toBe(before);
          if (outcome.ok) {
            const wasDisconnected = room
              .players()
              .filter((p) => !p.connected)
              .map((p) => p.userId);
            const { removedUserIds } = room.beginMatch(fakeUuid(), now);
            expect(removedUserIds, context).toEqual(wasDisconnected);
            expect(room.phase, context).toBe("countdown");
            expect(room.connectedPlayers().length, context).toBeGreaterThanOrEqual(
              LIMITS.minPlayersToStart,
            );
          }
          break;
        }
        case "back":
          outcome = room.checkBackToLobby(id);
          expect(JSON.stringify(room.toState()), context).toBe(before);
          if (outcome.ok) {
            room.backToLobby(now);
            expect(room.phase, context).toBe("lobby");
            expect(
              room.players().every((p) => p.connected),
              context,
            ).toBe(true);
          }
          break;
        case "advance":
          if (room.phase === "countdown") room.markPlaying();
          else if (room.phase === "playing") room.markResults(now);
          break;
        case "connect":
          room.setConnected(id, rand() < 0.5, now);
          break;
        case "migrate": {
          const next = room.migrateHost();
          if (next !== null) {
            expect(next, context).toBe(room.connectedPlayers()[0]?.userId);
            expect(room.hostUserId, context).toBe(next);
          }
          break;
        }
      }

      seenPhases.add(room.phase);
      if (outcome !== null) {
        seenCodes.add(codeOf(outcome));
        checkOutcome(outcome, context);
        if (!outcome.ok) expect(JSON.stringify(room.toState()), context).toBe(before);
      }
      checkInvariants(room, context);
      if (room.players().length === 0) room = fresh(now);
    }
  });

  it("reached every phase and every room-level outcome", () => {
    expect([...seenPhases].sort()).toEqual(["countdown", "lobby", "playing", "results"]);
    const roomLevel = SOCKET_ERROR_CODES.filter(
      (c) => !NOT_ROOM_CODES.includes(c) && c !== "room_not_found",
    );
    expect([...seenCodes].sort()).toEqual(["ok", ...roomLevel].sort());
  });
});
