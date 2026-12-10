import { describe, expect, it } from "vitest";
import { ROOM_CODE_ALPHABET } from "@kc/shared";
import { LIMITS } from "../config/limits";
import { createStaticCatalog } from "../content/catalog";
import { ManualClock } from "../time/manualClock";
import type { Logger } from "../util/logger";
import { scriptedRandom, type RandomSource } from "../util/random";
import type { Room, RoomMember, RoomOutcome } from "./Room";
import { RoomManager, type RoomManagerListener, type RoomRemovalReason } from "./RoomManager";

// ---------------------------------------------------------------- fixtures

const catalog = createStaticCatalog("test");
const MATCH_IDS = ["match-1", "match-2", "match-3", "match-4"];
const CHEFS = ["tomato", "basil", "blueberry", "mango", "taro", "peach"];
const MIN = 60_000;
const HOLD = LIMITS.lobbySlotHoldMs;
const MIGRATE = LIMITS.hostMigrationMs;
const EMPTY = LIMITS.emptyRoomMs;
const IDLE = LIMITS.idleLobbyMs;

function uid(i: number): string {
  return `user-${i}`;
}

function member(i: number): RoomMember {
  return { userId: uid(i), displayName: `Chef ${i}`, chefId: CHEFS[i % CHEFS.length] ?? "tomato" };
}

/** The `random.int` draws that make `generateRoomCode` produce `code`. */
function codeInts(code: string): number[] {
  return [...code].map((c) => {
    const i = ROOM_CODE_ALPHABET.indexOf(c);
    if (i < 0) throw new Error(`not a code character: ${c}`);
    return i;
  });
}

function expectOk<T>(outcome: RoomOutcome<T>): T {
  if (!outcome.ok) throw new Error(`expected ok, got ${outcome.code}`);
  return outcome.value;
}

function codeOf(outcome: RoomOutcome<unknown>): string {
  return outcome.ok ? "ok" : outcome.code;
}

/** Records every listener call as a line of text. */
class Recorder implements RoomManagerListener {
  events: string[] = [];
  roomChanged(room: Room): void {
    this.events.push(`changed ${room.code}`);
  }
  roomClosed(room: Room, reason: "idle" | "empty", formerUserIds: readonly string[]): void {
    this.events.push(`closed ${room.code} ${reason} [${formerUserIds.join(",")}]`);
  }
  playerRemoved(room: Room, userId: string, reason: RoomRemovalReason): void {
    this.events.push(`removed ${room.code} ${userId} ${reason}`);
  }
  /** The events since the last call, then forgets them. */
  take(): string[] {
    const out = this.events;
    this.events = [];
    return out;
  }
}

function recordingLogger(errors: string[]): Logger {
  return {
    info: () => undefined,
    warn: () => undefined,
    error: (msg) => {
      errors.push(msg);
    },
  };
}

interface Fixture {
  clock: ManualClock;
  m: RoomManager;
  rec: Recorder;
  errors: string[];
}

/** A manager whose rooms get `codes` in order and whose matches get MATCH_IDS in order.
 * `first` listeners are registered before the recorder. */
function setup(
  opts: { codes?: string[]; ints?: number[]; first?: RoomManagerListener[] } = {},
): Fixture {
  const clock = new ManualClock();
  const ints = opts.ints ?? (opts.codes ?? ["ABC234", "DEF567", "GHJ892"]).flatMap(codeInts);
  const random = scriptedRandom({ ints, uuids: [...MATCH_IDS] });
  const errors: string[] = [];
  const m = new RoomManager({ clock, random, catalog, logger: recordingLogger(errors) });
  for (const l of opts.first ?? []) m.addListener(l);
  const rec = new Recorder();
  m.addListener(rec);
  return { clock, m, rec, errors };
}

/** A lobby with players 0..n-1 (player 0 is host); the recorder is cleared. */
function lobby(f: Fixture, n: number): Room {
  const room = expectOk(f.m.create(member(0)));
  for (let i = 1; i < n; i++) expectOk(f.m.join(member(i), room.code));
  f.rec.take();
  return room;
}

function readyAll(f: Fixture, room: Room): void {
  for (const p of room.connectedPlayers()) expectOk(f.m.setReady(p.userId, true));
}

function playing(f: Fixture, n: number): Room {
  const room = lobby(f, n);
  readyAll(f, room);
  expectOk(f.m.start(uid(0)));
  f.m.markPlaying(room.code);
  f.rec.take();
  return room;
}

function results(f: Fixture, n: number): Room {
  const room = playing(f, n);
  f.m.markResults(room.code);
  f.rec.take();
  return room;
}

// ---------------------------------------------------------------- create and join

describe("create", () => {
  it("makes the caller host of a new lobby on the default level, and refuses a second room", () => {
    const f = setup();
    const room = expectOk(f.m.create(member(0)));
    expect(room.code).toBe("ABC234");
    expect(room.phase).toBe("lobby");
    expect(room.levelId).toBe(catalog.defaultLevelId);
    expect(room.hostUserId).toBe(uid(0));
    expect(room.player(uid(0))?.slot).toBe(0);
    expect(f.m.get("ABC234")).toBe(room);
    expect(f.m.findByUser(uid(0))).toBe(room);
    expect(f.m.roomCount()).toBe(1);
    expect(f.rec.take()).toEqual(["changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(1); // the idle timer

    expect(codeOf(f.m.create(member(0)))).toBe("already_in_room");
    expect(f.m.roomCount()).toBe(1);
    expect(f.rec.take()).toEqual([]);
    expect(f.clock.pendingTimers()).toBe(1);
  });

  it("refuses a user who is a member of another room", () => {
    const f = setup();
    const room = lobby(f, 2);
    expect(codeOf(f.m.create(member(1)))).toBe("already_in_room");
    expect(f.m.findByUser(uid(1))).toBe(room);
    expect(f.m.roomCount()).toBe(1);
  });

  it("retries a code that collides with a live room", () => {
    const f = setup({ codes: ["ABC234", "ABC234", "DEF567"] });
    const first = expectOk(f.m.create(member(0)));
    const second = expectOk(f.m.create(member(1)));
    expect(first.code).toBe("ABC234");
    expect(second.code).toBe("DEF567");
    expect(f.m.get("ABC234")).toBe(first);
    expect(f.m.get("DEF567")).toBe(second);
  });

  it("refuses with room_full and logs once when no free code can be found", () => {
    // Every draw is 0, so every candidate is AAAAAA, which the first room holds.
    const f = setup({ ints: Array.from({ length: 6 * 51 }, () => 0) });
    const first = expectOk(f.m.create(member(0)));
    expect(first.code).toBe("AAAAAA");
    f.rec.take();
    expect(codeOf(f.m.create(member(1)))).toBe("room_full");
    expect(f.errors).toHaveLength(1);
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.m.roomCount()).toBe(1);
    expect(f.rec.take()).toEqual([]);
    expect(f.clock.pendingTimers()).toBe(1);
  });

  it("reuses a code freed by a deleted room without reaching the old room", () => {
    const f = setup({ codes: ["ABC234", "ABC234"] });
    const old = lobby(f, 2);
    f.clock.advance(IDLE);
    expect(f.rec.take()).toEqual([`closed ABC234 idle [${uid(0)},${uid(1)}]`]);
    const fresh = expectOk(f.m.create(member(2)));
    expect(fresh.code).toBe("ABC234");
    expect(fresh).not.toBe(old);
    expect(f.m.get("abc234")).toBe(fresh);
    expect(f.m.findByUser(uid(0))).toBeUndefined();
    // The old room's players can join the new room: the index forgot them.
    expect(f.m.join(member(0), "ABC234").ok).toBe(true);
    expect(f.clock.pendingTimers()).toBe(1);
  });
});

describe("join", () => {
  it("finds a room by a lowercase or padded code and gives the lowest free slot", () => {
    const f = setup();
    const room = lobby(f, 1);
    expect(expectOk(f.m.join(member(1), "abc234"))).toBe(room);
    expect(expectOk(f.m.join(member(2), " aBc234 "))).toBe(room);
    expect(room.player(uid(1))?.slot).toBe(1);
    expect(room.player(uid(2))?.slot).toBe(2);
    expect(f.m.findByUser(uid(2))).toBe(room);
    expect(f.rec.take()).toEqual(["changed ABC234", "changed ABC234"]);
  });

  it("refuses an unknown or malformed code with room_not_found", () => {
    const f = setup();
    lobby(f, 1);
    for (const code of ["ZZZZZZ", "abc", "", "ABC23O", "ABC2345"]) {
      expect(codeOf(f.m.join(member(1), code)), code).toBe("room_not_found");
    }
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.rec.take()).toEqual([]);
  });

  it("checks the code before the caller's room", () => {
    const f = setup();
    lobby(f, 1);
    expect(codeOf(f.m.join(member(0), "ZZZZZZ"))).toBe("room_not_found");
  });

  it("refuses a caller already in a room, this one or another", () => {
    const f = setup();
    const a = lobby(f, 2);
    const b = expectOk(f.m.create(member(2)));
    expect(codeOf(f.m.join(member(1), b.code))).toBe("already_in_room");
    expect(codeOf(f.m.join(member(0), a.code))).toBe("already_in_room");
    expect(codeOf(f.m.join(member(1), a.code))).toBe("already_in_room");
    expect(f.m.findByUser(uid(1))).toBe(a);
    expect(b.players()).toHaveLength(1);
  });

  it("refuses a fifth player with room_full and a started room with match_in_progress", () => {
    const f = setup();
    const room = lobby(f, 4);
    expect(codeOf(f.m.join(member(4), room.code))).toBe("room_full");
    expect(f.m.findByUser(uid(4))).toBeUndefined();
    const two = setup();
    const started = playing(two, 2);
    expect(codeOf(two.m.join(member(4), started.code))).toBe("match_in_progress");
    expect(two.m.findByUser(uid(4))).toBeUndefined();
  });
});

// ---------------------------------------------------------------- leave and the user index

describe("leave and findByUser", () => {
  it("findByUser tracks join, leave, slot expiry and removal at a start", () => {
    const f = setup();
    const room = lobby(f, 4);
    expect([0, 1, 2, 3].map((i) => f.m.findByUser(uid(i)))).toEqual([room, room, room, room]);
    expectOk(f.m.leave(uid(3)));
    expect(f.m.findByUser(uid(3))).toBeUndefined();
    f.m.disconnect(uid(2));
    f.clock.advance(HOLD);
    expect(f.m.findByUser(uid(2))).toBeUndefined();
    f.m.disconnect(uid(1));
    expectOk(f.m.join(member(4), room.code));
    readyAll(f, room);
    expectOk(f.m.start(uid(0)));
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.m.findByUser(uid(0))).toBe(room);
    expect(f.m.findByUser(uid(4))).toBe(room);
  });

  it("frees the slot, reports it with the phase, and passes the host on", () => {
    const f = setup();
    const room = lobby(f, 3);
    const left = expectOk(f.m.leave(uid(0)));
    expect(left).toEqual({ room, slot: 0, phaseAtLeave: "lobby" });
    expect(room.hostUserId).toBe(uid(1));
    expect(f.m.findByUser(uid(0))).toBeUndefined();
    expect(f.rec.take()).toEqual([`removed ABC234 ${uid(0)} left`, "changed ABC234"]);
  });

  it("reports the phase of a leave during a match", () => {
    const f = setup();
    const room = playing(f, 3);
    expect(expectOk(f.m.leave(uid(2)))).toEqual({ room, slot: 2, phaseAtLeave: "playing" });
  });

  it("refuses a user in no room with not_in_room", () => {
    const f = setup();
    lobby(f, 1);
    expect(codeOf(f.m.leave(uid(5)))).toBe("not_in_room");
    expect(f.rec.take()).toEqual([]);
  });

  it("deletes the room at once when the last player leaves", () => {
    const f = setup();
    const room = lobby(f, 2);
    f.m.disconnect(uid(1));
    f.rec.take();
    expect(f.clock.pendingTimers()).toBe(2);
    expectOk(f.m.leave(uid(1)));
    expectOk(f.m.leave(uid(0)));
    expect(f.rec.take()).toEqual([
      `removed ABC234 ${uid(1)} left`,
      "changed ABC234",
      `removed ABC234 ${uid(0)} left`,
      "closed ABC234 empty []",
    ]);
    expect(f.m.get(room.code)).toBeUndefined();
    expect(f.m.roomCount()).toBe(0);
    expect(f.clock.pendingTimers()).toBe(0);
    expect(codeOf(f.m.join(member(2), "ABC234"))).toBe("room_not_found");
  });
});

// ---------------------------------------------------------------- lobby actions

describe("lobby actions", () => {
  it("notify once per successful change and never for a refusal", () => {
    const f = setup();
    const room = lobby(f, 2);
    expectOk(f.m.setReady(uid(1), true));
    expectOk(f.m.setChef(uid(1), "mango"));
    expect(codeOf(f.m.setChef(uid(1), "banana"))).toBe("invalid_chef");
    expectOk(f.m.setLevel(uid(0), "night-market"));
    expect(codeOf(f.m.setLevel(uid(0), "moon-base"))).toBe("invalid_level");
    expect(codeOf(f.m.setLevel(uid(1), "night-market"))).toBe("not_host");
    expect(codeOf(f.m.setReady(uid(5), true))).toBe("not_in_room");
    expect(f.rec.take()).toEqual(["changed ABC234", "changed ABC234", "changed ABC234"]);
    expect(room.player(uid(1))?.chefId).toBe("mango");
    expect(room.levelId).toBe("night-market");
    expect(room.player(uid(1))?.ready).toBe(false); // setLevel clears ready flags
  });

  it("start refusals pass through and change nothing", () => {
    const f = setup();
    const room = lobby(f, 2);
    expect(codeOf(f.m.start(uid(1)))).toBe("not_host");
    expect(codeOf(f.m.start(uid(5)))).toBe("not_in_room");
    expect(codeOf(f.m.start(uid(0)))).toBe("players_not_ready");
    expect(codeOf(f.m.restart(uid(0)))).toBe("wrong_phase");
    expect(codeOf(f.m.backToLobby(uid(0)))).toBe("wrong_phase");
    expect(room.phase).toBe("lobby");
    expect(f.rec.take()).toEqual([]);
  });

  it("start begins a match with a new id from the random source", () => {
    const f = setup();
    const room = lobby(f, 2);
    readyAll(f, room);
    f.rec.take();
    expect(expectOk(f.m.start(uid(0)))).toEqual({ room, matchId: "match-1" });
    expect(room.phase).toBe("countdown");
    expect(room.matchId).toBe("match-1");
    expect(f.rec.take()).toEqual(["changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(0); // leaving the lobby cancels the idle timer
  });

  it("a lobby start removes a disconnected, unready member as slot_expired and cancels their hold", () => {
    const f = setup();
    const room = lobby(f, 3);
    expectOk(f.m.setReady(uid(0), true));
    expectOk(f.m.setReady(uid(1), true));
    f.m.disconnect(uid(2));
    f.rec.take();
    expect(f.clock.pendingTimers()).toBe(2); // idle + uid(2)'s hold
    expectOk(f.m.start(uid(0)));
    expect(f.rec.take()).toEqual([`removed ABC234 ${uid(2)} slot_expired`, "changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(0);
    expect(f.m.findByUser(uid(2))).toBeUndefined();
    expect(room.player(uid(2))).toBeUndefined();
    f.clock.advance(HOLD);
    expect(f.rec.take()).toEqual([]);
  });
});

// ---------------------------------------------------------------- lobby slot hold

describe("lobby slot hold", () => {
  it("keeps a disconnected player's slot for 20 s, then removes them", () => {
    const f = setup();
    const room = lobby(f, 2);
    f.m.disconnect(uid(1));
    expect(room.player(uid(1))?.connected).toBe(false);
    expect(f.rec.take()).toEqual(["changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(2);
    f.clock.advance(19_999);
    expect(room.player(uid(1))).toBeDefined();
    expect(f.rec.take()).toEqual([]);
    f.clock.advance(1);
    expect(room.player(uid(1))).toBeUndefined();
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.rec.take()).toEqual([`removed ABC234 ${uid(1)} slot_expired`, "changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(1);
  });

  it("a reconnect at +10 s cancels the removal", () => {
    const f = setup();
    const room = lobby(f, 2);
    f.m.disconnect(uid(1));
    f.clock.advance(10_000);
    expect(f.m.connect(uid(1))).toBe(room);
    expect(room.player(uid(1))?.connected).toBe(true);
    expect(f.clock.pendingTimers()).toBe(1);
    f.clock.advance(HOLD);
    expect(room.player(uid(1))).toBeDefined();
  });

  it("a second disconnect restarts the hold: removal is 20 s after it, not after the first", () => {
    const f = setup();
    const room = lobby(f, 2);
    f.m.disconnect(uid(1));
    f.clock.advance(5_000);
    f.m.connect(uid(1));
    f.clock.advance(10_000);
    f.m.disconnect(uid(1)); // +15 s
    expect(f.clock.pendingTimers()).toBe(2);
    f.clock.advance(5_000); // +20 s: the first hold would end here
    expect(room.player(uid(1))).toBeDefined();
    f.clock.advance(14_999); // +34.999 s
    expect(room.player(uid(1))).toBeDefined();
    f.rec.take();
    f.clock.advance(1); // +35 s
    expect(room.player(uid(1))).toBeUndefined();
    expect(f.rec.take()).toEqual([`removed ABC234 ${uid(1)} slot_expired`, "changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(1);
  });

  it("a repeated disconnect changes nothing and starts no second timer", () => {
    const f = setup();
    lobby(f, 2);
    f.m.disconnect(uid(1));
    f.clock.advance(5_000);
    f.m.disconnect(uid(1));
    f.m.disconnect(uid(5)); // in no room
    expect(f.rec.take()).toEqual(["changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(2);
    f.clock.advance(HOLD - 5_000);
    expect(f.m.findByUser(uid(1))).toBeUndefined();
  });

  it("passes the host of an expired slot to the lowest connected slot", () => {
    const f = setup();
    const room = lobby(f, 4);
    expectOk(f.m.leave(uid(1))); // slot 1 free
    expectOk(f.m.join(member(4), room.code)); // takes slot 1
    f.m.disconnect(uid(0));
    f.clock.advance(HOLD);
    expect(room.hostUserId).toBe(uid(4));
    expect(room.player(uid(4))?.slot).toBe(1);
  });

  it("deletes the room when the expired slot was the last one", () => {
    const f = setup();
    const room = lobby(f, 1);
    f.m.disconnect(uid(0));
    expect(f.clock.pendingTimers()).toBe(3); // idle, hold, empty
    f.rec.take();
    f.clock.advance(HOLD);
    expect(f.rec.take()).toEqual([
      `removed ABC234 ${uid(0)} slot_expired`,
      "closed ABC234 empty []",
    ]);
    expect(f.m.get(room.code)).toBeUndefined();
    expect(f.clock.pendingTimers()).toBe(0);
  });
});

// ---------------------------------------------------------------- matches

describe("during a match", () => {
  it("holds a disconnected player's slot with no timer while another player is connected", () => {
    const f = setup();
    const room = playing(f, 2);
    f.m.disconnect(uid(1));
    expect(f.clock.pendingTimers()).toBe(0);
    f.clock.advance(10 * MIN);
    expect(room.player(uid(1))?.connected).toBe(false);
    expect(f.m.findByUser(uid(1))).toBe(room);
    expect(f.rec.take()).toEqual(["changed ABC234"]);
  });

  it("holds the slot during the countdown too", () => {
    const f = setup();
    const room = lobby(f, 2);
    readyAll(f, room);
    expectOk(f.m.start(uid(0)));
    f.m.disconnect(uid(0));
    expect(f.clock.pendingTimers()).toBe(0);
    f.clock.advance(10 * MIN);
    expect(room.hostUserId).toBe(uid(0));
    expect(f.m.findByUser(uid(0))).toBe(room);
  });

  it("markPlaying and markResults move the phase and notify once", () => {
    const f = setup();
    const room = lobby(f, 2);
    readyAll(f, room);
    expectOk(f.m.start(uid(0)));
    f.rec.take();
    f.m.markPlaying("abc234");
    expect(room.phase).toBe("playing");
    f.m.markResults(room.code);
    expect(room.phase).toBe("results");
    expect(f.rec.take()).toEqual(["changed ABC234", "changed ABC234"]);
  });

  it("markPlaying and markResults are no-ops for an unknown code or the wrong phase", () => {
    const f = setup();
    const room = lobby(f, 2);
    for (const code of ["ZZZZZZ", "??", room.code]) {
      expect(() => f.m.markPlaying(code)).not.toThrow();
      expect(() => f.m.markResults(code)).not.toThrow();
    }
    expect(room.phase).toBe("lobby");
    readyAll(f, room);
    expectOk(f.m.start(uid(0)));
    f.m.markResults(room.code); // countdown: not yet
    expect(room.phase).toBe("countdown");
    f.m.markPlaying(room.code);
    f.m.markPlaying(room.code); // twice
    expect(room.phase).toBe("playing");
    f.m.markResults(room.code);
    f.m.markResults(room.code); // twice
    f.m.markPlaying(room.code); // late
    expect(room.phase).toBe("results");
    f.rec.take();
    expectOk(f.m.backToLobby(uid(0)));
    f.m.markResults(room.code); // the room moved on
    expect(room.phase).toBe("lobby");
    expect(f.rec.take()).toEqual(["changed ABC234"]);
    expect(f.errors).toEqual([]);
  });
});

// ---------------------------------------------------------------- results and host migration

describe("results and host migration", () => {
  it("migrates a host who was disconnected at match end 20 s after the disconnect", () => {
    const f = setup();
    const room = playing(f, 3);
    f.m.disconnect(uid(0));
    f.clock.advance(5_000);
    expect(f.clock.pendingTimers()).toBe(0);
    f.m.markResults(room.code);
    expect(f.clock.pendingTimers()).toBe(1);
    f.rec.take();
    f.clock.advance(14_999);
    expect(room.hostUserId).toBe(uid(0));
    f.clock.advance(1);
    expect(room.hostUserId).toBe(uid(1));
    expect(room.player(uid(0))).toBeDefined(); // the slot is still held
    expect(f.rec.take()).toEqual(["changed ABC234"]);
    expect(f.clock.pendingTimers()).toBe(0);
  });

  it("migrates at once when the host was away for more than 20 s at match end", () => {
    const f = setup();
    const room = playing(f, 2);
    f.m.disconnect(uid(0));
    f.clock.advance(30_000);
    f.m.markResults(room.code);
    expect(f.clock.pendingTimers()).toBe(1);
    f.clock.advance(0);
    expect(room.hostUserId).toBe(uid(1));
    expect(f.clock.pendingTimers()).toBe(0);
  });

  it("migrates 20 s after the host disconnects in results; a non-host disconnect starts no timer", () => {
    const f = setup();
    const room = results(f, 3);
    f.m.disconnect(uid(2));
    expect(f.clock.pendingTimers()).toBe(0);
    f.m.disconnect(uid(0));
    expect(f.clock.pendingTimers()).toBe(1);
    f.clock.advance(MIGRATE - 1);
    expect(room.hostUserId).toBe(uid(0));
    f.clock.advance(1);
    expect(room.hostUserId).toBe(uid(1));
    f.clock.advance(10 * MIN);
    expect(room.players()).toHaveLength(3); // results holds every slot
  });

  it("a host who reconnects at +5 s stays host", () => {
    const f = setup();
    const room = results(f, 2);
    f.m.disconnect(uid(0));
    f.clock.advance(5_000);
    expect(f.m.connect(uid(0))).toBe(room);
    expect(f.clock.pendingTimers()).toBe(0);
    f.clock.advance(MIGRATE);
    expect(room.hostUserId).toBe(uid(0));
  });

  it("a pending migration does nothing once the host has left", () => {
    const f = setup();
    const room = results(f, 3);
    f.m.disconnect(uid(0));
    expect(f.clock.pendingTimers()).toBe(1);
    f.clock.advance(10_000);
    expectOk(f.m.leave(uid(0)));
    expect(room.hostUserId).toBe(uid(1));
    expect(f.clock.pendingTimers()).toBe(0);
    f.rec.take();
    f.clock.advance(MIGRATE);
    expect(f.rec.take()).toEqual([]);
    expect(room.hostUserId).toBe(uid(1));
  });

  it("waits while nobody else is connected, and migrates once a player is back", () => {
    const f = setup();
    const room = results(f, 2);
    f.m.disconnect(uid(1));
    f.m.disconnect(uid(0));
    expect(f.clock.pendingTimers()).toBe(1); // only the empty-room timer
    f.clock.advance(30_000);
    expect(room.hostUserId).toBe(uid(0));
    f.m.connect(uid(1));
    expect(f.clock.pendingTimers()).toBe(1); // the migration, already due
    f.clock.advance(0);
    expect(room.hostUserId).toBe(uid(1));
    expect(f.clock.pendingTimers()).toBe(0);
  });

  it("restart removes players still disconnected as dropped_after_match", () => {
    const f = setup();
    const room = results(f, 3);
    f.m.disconnect(uid(2));
    f.rec.take();
    expect(expectOk(f.m.restart(uid(0)))).toEqual({ room, matchId: "match-2" });
    expect(room.phase).toBe("countdown");
    expect(room.player(uid(2))).toBeUndefined();
    expect(f.m.findByUser(uid(2))).toBeUndefined();
    expect(f.rec.take()).toEqual([
      `removed ABC234 ${uid(2)} dropped_after_match`,
      "changed ABC234",
    ]);
    expect(f.clock.pendingTimers()).toBe(0);
  });

  it("only the host may restart; after a migration the new host restarts and the old one is dropped", () => {
    const f = setup();
    const room = results(f, 3);
    f.m.disconnect(uid(0));
    expect(codeOf(f.m.restart(uid(1)))).toBe("not_host");
    f.clock.advance(MIGRATE);
    expect(room.hostUserId).toBe(uid(1));
    expectOk(f.m.restart(uid(1)));
    expect(f.rec.take()).toContain(`removed ABC234 ${uid(0)} dropped_after_match`);
    expect(f.clock.pendingTimers()).toBe(0);
  });

  it("backToLobby removes disconnected players, clears ready flags and starts the idle timer", () => {
    const f = setup();
    const room = results(f, 3);
    f.m.disconnect(uid(2));
    f.rec.take();
    expectOk(f.m.backToLobby(uid(0)));
    expect(room.phase).toBe("lobby");
    expect(room.players().map((p) => p.userId)).toEqual([uid(0), uid(1)]);
    expect(room.players().every((p) => !p.ready)).toBe(true);
    expect(f.m.findByUser(uid(2))).toBeUndefined();
    expect(f.rec.take()).toEqual([
      `removed ABC234 ${uid(2)} dropped_after_match`,
      "changed ABC234",
    ]);
    expect(f.clock.pendingTimers()).toBe(1);
  });

  it("backToLobby refusals pass through", () => {
    const f = setup();
    results(f, 2);
    expect(codeOf(f.m.backToLobby(uid(1)))).toBe("not_host");
    expect(codeOf(f.m.backToLobby(uid(5)))).toBe("not_in_room");
    expect(f.rec.take()).toEqual([]);
  });

  it("backToLobby with every player disconnected deletes the room", () => {
    const f = setup();
    const room = results(f, 2);
    f.m.disconnect(uid(1));
    f.m.disconnect(uid(0));
    f.rec.take();
    expect(expectOk(f.m.backToLobby(uid(0)))).toBe(room);
    expect(f.rec.take()).toEqual([
      `removed ABC234 ${uid(0)} dropped_after_match`,
      `removed ABC234 ${uid(1)} dropped_after_match`,
      "closed ABC234 empty []",
    ]);
    expect(f.m.get(room.code)).toBeUndefined();
    expect(f.m.findByUser(uid(0))).toBeUndefined();
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.clock.pendingTimers()).toBe(0);
  });
});

// ---------------------------------------------------------------- empty rooms

describe("empty room", () => {
  it("is deleted 60 s after every player disconnected during playing", () => {
    const f = setup();
    const room = playing(f, 2);
    f.m.disconnect(uid(0));
    f.m.disconnect(uid(1));
    expect(f.clock.pendingTimers()).toBe(1);
    f.rec.take();
    f.clock.advance(EMPTY - 1);
    expect(f.m.get(room.code)).toBe(room);
    f.clock.advance(1);
    expect(f.rec.take()).toEqual([`closed ABC234 empty [${uid(0)},${uid(1)}]`]);
    expect(room.phase).toBe("playing");
    expect(f.m.get(room.code)).toBeUndefined();
    expect(f.m.findByUser(uid(0))).toBeUndefined();
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.m.roomCount()).toBe(0);
    expect(f.clock.pendingTimers()).toBe(0);
    // Late calls about the deleted room are harmless.
    f.m.markResults(room.code);
    expect(f.m.connect(uid(0))).toBeUndefined();
    f.m.disconnect(uid(1));
    expect(f.rec.take()).toEqual([]);
  });

  it("a reconnect at +59 s cancels it", () => {
    const f = setup();
    const room = playing(f, 2);
    f.m.disconnect(uid(0));
    f.m.disconnect(uid(1));
    f.clock.advance(59_000);
    f.m.connect(uid(1));
    expect(f.clock.pendingTimers()).toBe(0);
    f.clock.advance(10 * MIN);
    expect(f.m.get(room.code)).toBe(room);
  });

  it("a second empty spell gets its own 60 s", () => {
    const f = setup();
    const room = playing(f, 2);
    f.m.disconnect(uid(0));
    f.m.disconnect(uid(1)); // t = 0
    f.clock.advance(30_000);
    f.m.connect(uid(0));
    f.clock.advance(10_000);
    f.m.disconnect(uid(0)); // t = 40 s
    f.clock.advance(EMPTY - 40_000 + 20_000); // t = 80 s: past the first deadline
    expect(f.m.get(room.code)).toBe(room);
    f.clock.advance(19_999);
    expect(f.m.get(room.code)).toBe(room);
    f.clock.advance(1); // t = 100 s
    expect(f.m.get(room.code)).toBeUndefined();
  });

  it("starts when the last connected player leaves while the others are away", () => {
    const f = setup();
    const room = playing(f, 3);
    f.m.disconnect(uid(1));
    f.m.disconnect(uid(2));
    expect(f.clock.pendingTimers()).toBe(0);
    expectOk(f.m.leave(uid(0)));
    expect(f.clock.pendingTimers()).toBe(1);
    f.rec.take();
    f.clock.advance(EMPTY);
    expect(f.rec.take()).toEqual([`closed ABC234 empty [${uid(1)},${uid(2)}]`]);
    expect(f.m.get(room.code)).toBeUndefined();
  });

  it("keeps running from playing into results", () => {
    const f = setup();
    const room = playing(f, 2);
    f.m.disconnect(uid(1));
    f.m.disconnect(uid(0));
    f.clock.advance(30_000);
    f.m.markResults(room.code);
    expect(f.clock.pendingTimers()).toBe(1);
    f.clock.advance(30_000);
    expect(f.m.get(room.code)).toBeUndefined();
    expect(f.clock.pendingTimers()).toBe(0);
  });
});

// ---------------------------------------------------------------- idle lobbies

describe("idle lobby", () => {
  it("is closed after 30 min without activity", () => {
    const f = setup();
    const room = lobby(f, 2);
    f.clock.advance(IDLE - 1);
    expect(f.m.get(room.code)).toBe(room);
    f.clock.advance(1);
    expect(f.rec.take()).toEqual([`closed ABC234 idle [${uid(0)},${uid(1)}]`]);
    expect(f.m.get(room.code)).toBeUndefined();
    expect(f.m.findByUser(uid(0))).toBeUndefined();
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.clock.pendingTimers()).toBe(0);
  });

  it("an action at +29 min pushes the close to +59 min", () => {
    const f = setup();
    const room = lobby(f, 2);
    f.clock.advance(29 * MIN);
    expectOk(f.m.setReady(uid(1), true));
    f.clock.advance(30 * MIN - 1);
    expect(f.m.get(room.code)).toBe(room);
    f.clock.advance(1);
    expect(f.m.get(room.code)).toBeUndefined();
  });

  it("a refused action is not activity", () => {
    const f = setup();
    const room = lobby(f, 2);
    f.clock.advance(29 * MIN);
    expect(codeOf(f.m.setLevel(uid(1), "night-market"))).toBe("not_host");
    f.clock.advance(MIN);
    expect(f.m.get(room.code)).toBeUndefined();
  });

  it("never closes a room in playing", () => {
    const f = setup();
    const room = playing(f, 2);
    expect(f.clock.pendingTimers()).toBe(0);
    f.clock.advance(3 * 60 * MIN);
    expect(f.m.get(room.code)).toBe(room);
  });

  it("a lobby that left and came back gets a fresh 30 min, not the old deadline", () => {
    const f = setup();
    const room = lobby(f, 2); // t = 0
    f.clock.advance(10 * MIN);
    readyAll(f, room);
    expectOk(f.m.start(uid(0)));
    f.m.markPlaying(room.code);
    f.clock.advance(10 * MIN);
    f.m.markResults(room.code); // t = 20 min
    f.clock.advance(5 * MIN);
    expectOk(f.m.backToLobby(uid(0))); // t = 25 min
    expect(f.clock.pendingTimers()).toBe(1);
    f.clock.advance(5 * MIN); // t = 30 min: the first deadline
    expect(f.m.get(room.code)).toBe(room);
    f.clock.advance(25 * MIN - 1);
    expect(f.m.get(room.code)).toBe(room);
    f.rec.take();
    f.clock.advance(1); // t = 55 min
    expect(f.rec.take()).toEqual([`closed ABC234 idle [${uid(0)},${uid(1)}]`]);
  });
});

// ---------------------------------------------------------------- connect

describe("connect", () => {
  it("returns undefined for a user who owns no slot", () => {
    const f = setup();
    lobby(f, 1);
    expect(f.m.connect(uid(5))).toBeUndefined();
    expect(f.rec.take()).toEqual([]);
  });

  it("marks the player connected and notifies", () => {
    const f = setup();
    const room = playing(f, 2);
    f.m.disconnect(uid(1));
    f.rec.take();
    expect(f.m.connect(uid(1))).toBe(room);
    expect(room.player(uid(1))?.connected).toBe(true);
    expect(f.rec.take()).toEqual(["changed ABC234"]);
  });
});

// ---------------------------------------------------------------- listeners

describe("listeners", () => {
  it("see the manager's finished state from inside a call", () => {
    const seen: string[] = [];
    const ref: { m?: RoomManager } = {};
    const probe: RoomManagerListener = {
      roomChanged: (room) => {
        for (const p of room.players()) {
          seen.push(`${p.userId}:${ref.m?.findByUser(p.userId) === room ? "indexed" : "missing"}`);
        }
      },
      roomClosed: (room) => {
        seen.push(`closed:${ref.m?.get(room.code) === undefined ? "gone" : "still there"}`);
      },
      playerRemoved: (room, userId) => {
        seen.push(`removed:${ref.m?.findByUser(userId) === undefined ? "unindexed" : "indexed"}`);
      },
    };
    const f = setup({ first: [probe] });
    ref.m = f.m;
    const room = expectOk(f.m.create(member(0)));
    expectOk(f.m.join(member(1), room.code));
    expectOk(f.m.leave(uid(1)));
    expectOk(f.m.leave(uid(0)));
    expect(seen).toEqual([
      `${uid(0)}:indexed`,
      `${uid(0)}:indexed`,
      `${uid(1)}:indexed`,
      "removed:unindexed",
      `${uid(0)}:indexed`,
      "removed:unindexed",
      "closed:gone",
    ]);
  });

  it("may call back into the manager without corrupting it or seeing a dead room", () => {
    const ref: { m?: RoomManager } = {};
    let fired = false;
    const reentrant: RoomManagerListener = {
      roomChanged: (room) => {
        if (ref.m?.get(room.code) !== room) throw new Error("roomChanged for a dead room");
        room.toState();
      },
      roomClosed: () => undefined,
      playerRemoved: () => {
        if (fired) return;
        fired = true;
        expectOk(ref.m?.leave(uid(1)) ?? { ok: false, code: "not_in_room" });
      },
    };
    const f = setup({ first: [reentrant] });
    ref.m = f.m;
    const room = lobby(f, 2);
    expectOk(f.m.leave(uid(0)));
    expect(f.rec.take()).toEqual([
      `removed ABC234 ${uid(0)} left`,
      `removed ABC234 ${uid(1)} left`,
      "closed ABC234 empty []",
    ]);
    expect(f.errors).toEqual([]);
    expect(f.m.get(room.code)).toBeUndefined();
    expect(f.m.findByUser(uid(0))).toBeUndefined();
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.m.roomCount()).toBe(0);
    expect(f.clock.pendingTimers()).toBe(0);
  });

  it("a listener that throws is logged once per call and stops neither the others nor the manager", () => {
    const thrower: RoomManagerListener = {
      roomChanged: () => {
        throw new Error("boom");
      },
      roomClosed: () => {
        throw new Error("boom");
      },
      playerRemoved: () => {
        throw new Error("boom");
      },
    };
    const f = setup({ first: [thrower] });
    const room = expectOk(f.m.create(member(0)));
    expectOk(f.m.join(member(1), room.code));
    f.m.disconnect(uid(1));
    f.clock.advance(HOLD);
    expect(f.rec.take()).toEqual([
      "changed ABC234",
      "changed ABC234",
      "changed ABC234",
      `removed ABC234 ${uid(1)} slot_expired`,
      "changed ABC234",
    ]);
    expect(f.errors).toHaveLength(5);
    expect(f.m.findByUser(uid(1))).toBeUndefined();
    expect(f.clock.pendingTimers()).toBe(1);
    f.clock.advance(IDLE);
    expect(f.rec.take()).toEqual([`closed ABC234 idle [${uid(0)}]`]);
    expect(f.errors).toHaveLength(6);
    expect(f.m.findByUser(uid(0))).toBeUndefined();
    expect(f.m.roomCount()).toBe(0);
    expect(f.clock.pendingTimers()).toBe(0);
    expect(f.m.create(member(0)).ok).toBe(true);
  });
});

// ---------------------------------------------------------------- shutdown

describe("closeAll", () => {
  it("clears every timer, may be called twice, and later calls neither throw nor start timers", () => {
    const f = setup();
    const a = lobby(f, 3);
    f.m.disconnect(uid(2));
    const b = expectOk(f.m.create(member(3)));
    expectOk(f.m.join(member(4), b.code));
    readyAll(f, b);
    expectOk(f.m.start(uid(3)));
    f.m.markPlaying(b.code);
    f.m.disconnect(uid(3));
    f.m.disconnect(uid(4));
    expect(f.clock.pendingTimers()).toBe(3); // a: idle + hold; b: empty
    f.m.closeAll();
    expect(f.clock.pendingTimers()).toBe(0);
    f.m.closeAll();
    expect(f.clock.pendingTimers()).toBe(0);
    expect(() => {
      f.m.disconnect(uid(1));
      f.m.connect(uid(2));
      f.m.connect(uid(3));
      f.m.markResults(b.code);
      f.m.markPlaying(a.code);
    }).not.toThrow();
    expect(f.clock.pendingTimers()).toBe(0);
    f.rec.take();
    f.clock.advance(2 * 60 * MIN);
    expect(f.rec.take()).toEqual([]); // no timer removed or closed anything
    expect(f.m.roomCount()).toBe(2);
    expect(f.errors).toEqual([]);
  });
});

// ---------------------------------------------------------------- randomised invariants

/** mulberry32: a small seeded PRNG for reproducible runs. */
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

/** A seeded RandomSource whose room codes use only 2 letters (64 codes), so collisions and
 * reuse of a deleted room's code really happen. */
function seededSource(rand: () => number): RandomSource {
  const int = (max: number): number => Math.floor(rand() * max);
  return {
    int: (max) => int(Math.min(max, 2)),
    bytes: (n) => Buffer.from(Array.from({ length: n }, () => int(256))),
    uuid: () => Array.from({ length: 32 }, () => int(16).toString(16)).join(""),
  };
}

type FuzzOp =
  | "create"
  | "join"
  | "leave"
  | "ready"
  | "chef"
  | "level"
  | "start"
  | "markPlaying"
  | "markResults"
  | "restart"
  | "back"
  | "connect"
  | "disconnect"
  | "advance";

const FUZZ_WEIGHTS: Record<FuzzOp, number> = {
  create: 2,
  join: 4,
  leave: 1,
  ready: 6,
  chef: 1,
  level: 1,
  start: 4,
  markPlaying: 3,
  markResults: 3,
  restart: 2,
  back: 2,
  connect: 4,
  disconnect: 3,
  advance: 4,
};
const FUZZ_OPS: readonly FuzzOp[] = (Object.keys(FUZZ_WEIGHTS) as FuzzOp[]).flatMap((op) =>
  Array.from({ length: FUZZ_WEIGHTS[op] }, () => op),
);
const ADVANCES = [0, 1, 999, 5_000, 15_000, 19_999, 20_000, 45_000, 60_000, 10 * MIN, 30 * MIN];
const POOL = Array.from({ length: 6 }, (_, i) => i);

/** Runs one seeded sequence, checking the whole manager after every step. */
function fuzz(seed: number, steps: number, seen: Set<string>): void {
  const rand = seeded(seed);
  const pick = <T>(xs: readonly T[]): T => {
    const x = xs[Math.floor(rand() * xs.length)];
    if (x === undefined) throw new Error("pick from an empty list");
    return x;
  };
  const clock = new ManualClock();
  const errors: string[] = [];
  const m = new RoomManager({
    clock,
    random: seededSource(rand),
    catalog,
    logger: recordingLogger(errors),
  });
  const rooms: Room[] = []; // every room ever created
  const violations: string[] = [];
  let ctx = "";
  let advancing = false;
  // What the test's own model knows, refreshed after every step.
  const zeroSince = new Map<Room, number>(); // when the room last had no connected player
  const hostSince = new Map<Room, { key: string; since: number }>(); // when migration became due-able
  const hostBefore = new Map<Room, string>();
  const awayAt = new Map<string, number>(); // disconnectedAt by user
  const bad = (msg: string): void => {
    violations.push(`${ctx}: ${msg}`);
  };
  const live = (): Room[] => rooms.filter((r) => m.get(r.code) === r);

  m.addListener({
    roomChanged(room) {
      if (m.get(room.code) !== room) bad("roomChanged for a room that is not live");
      if (room.isEmpty) bad("roomChanged for an empty room");
      else room.toState();
      for (const p of room.players()) {
        if (m.findByUser(p.userId) !== room) bad(`${p.userId} not indexed in roomChanged`);
      }
      const before = hostBefore.get(room);
      if (advancing && before !== undefined && before !== room.hostUserId) {
        const old = room.player(before);
        if (old !== undefined) {
          seen.add("timer:host");
          const since = hostSince.get(room)?.since;
          const away = old.disconnectedAt;
          if (room.phase !== "results" || away === null || since === undefined) {
            bad("migration outside results or without a disconnected host");
          } else if (clock.now() !== Math.max(away + MIGRATE, since)) {
            bad(`migration at the wrong time (${clock.now() - away} ms after the disconnect)`);
          }
        }
      }
      hostBefore.set(room, room.hostUserId);
    },
    roomClosed(room, reason, formerUserIds) {
      if (m.get(room.code) === room) bad("roomClosed for a room still live");
      for (const id of formerUserIds) {
        if (m.findByUser(id) === room) bad(`${id} still indexed to a closed room`);
      }
      if (reason === "idle") {
        seen.add("timer:idle");
        if (!advancing || room.phase !== "lobby" || clock.now() - room.lastActivityAt !== IDLE) {
          bad("idle close at the wrong time or phase");
        }
      } else if (formerUserIds.length > 0) {
        seen.add("timer:empty");
        const since = zeroSince.get(room);
        if (!advancing || since === undefined || clock.now() !== since + EMPTY) {
          bad("empty-room close at the wrong time");
        }
      } else {
        seen.add("closed:empty-at-once");
        if (!room.isEmpty) bad("closed with no former users but players left");
      }
    },
    playerRemoved(room, userId, reason) {
      if (m.findByUser(userId) === room) bad(`${userId} still indexed after removal`);
      if (room.player(userId) !== undefined) bad(`${userId} still in the room after removal`);
      seen.add(`removed:${reason}`);
      if (reason === "slot_expired" && advancing) {
        seen.add("timer:hold");
        const at = awayAt.get(userId);
        if (at === undefined || clock.now() !== at + HOLD) bad("slot expired at the wrong time");
      }
    },
  });

  /** Checks every invariant and refreshes the model; returns nothing, records violations. */
  const check = (): void => {
    const now = clock.now();
    const rs = live();
    if (m.roomCount() !== rs.length) bad(`roomCount ${m.roomCount()} but ${rs.length} live`);
    let timers = 0;
    for (const room of rs) {
      if (room.isEmpty) bad("an empty room is live");
      const players = room.players();
      const connected = players.filter((p) => p.connected);
      for (const p of players) {
        if (m.findByUser(p.userId) !== room) bad(`${p.userId} in ${room.code} but not indexed`);
        if (p.disconnectedAt !== null) awayAt.set(p.userId, p.disconnectedAt);
      }
      const dues: number[] = [];
      if (room.phase === "lobby") {
        dues.push(room.lastActivityAt + IDLE);
        for (const p of players) if (p.disconnectedAt !== null) dues.push(p.disconnectedAt + HOLD);
      }
      const host = room.player(room.hostUserId);
      if (room.phase === "results" && host?.disconnectedAt != null && connected.length > 0) {
        const key = `${host.userId}@${host.disconnectedAt}`;
        let h = hostSince.get(room);
        if (h?.key !== key) {
          h = { key, since: now };
          hostSince.set(room, h);
        }
        dues.push(Math.max(host.disconnectedAt + MIGRATE, h.since));
      } else {
        hostSince.delete(room);
      }
      if (connected.length === 0) {
        const since = zeroSince.get(room) ?? now;
        zeroSince.set(room, since);
        dues.push(since + EMPTY);
      } else {
        zeroSince.delete(room);
      }
      for (const due of dues) {
        if (advancing ? due <= now : due < now) bad(`a timer due at ${due - now} ms did not fire`);
      }
      timers += dues.length;
      hostBefore.set(room, room.hostUserId);
    }
    for (const i of POOL) {
      const r = m.findByUser(uid(i));
      if (r !== undefined && (m.get(r.code) !== r || r.player(uid(i)) === undefined)) {
        bad(`${uid(i)} indexed to a room that is dead or lacks them`);
      }
    }
    if (clock.pendingTimers() !== timers) {
      bad(`${clock.pendingTimers()} pending timers, the state implies ${timers}`);
    }
    if (errors.length > 0) bad(`logged errors: ${errors.join("; ")}`);
  };

  for (let step = 0; step < steps; step++) {
    const op = pick(FUZZ_OPS);
    const user = pick(POOL);
    ctx = `seed ${seed} step ${step} ${op} by ${uid(user)}`;
    advancing = op === "advance";
    const someCode = (): string => {
      const code = rooms.length > 0 && rand() < 0.9 ? pick(rooms).code : "ZZZZZZ";
      return rand() < 0.3 ? code.toLowerCase() : code;
    };
    const actor = (): string => {
      const rs = live();
      return rs.length > 0 && rand() < 0.6 ? pick(rs).hostUserId : uid(user);
    };
    let out = "";
    switch (op) {
      case "create": {
        const o = m.create(member(user));
        if (o.ok) rooms.push(o.value);
        out = codeOf(o);
        break;
      }
      case "join":
        out = codeOf(m.join(member(user), someCode()));
        break;
      case "leave":
        out = codeOf(m.leave(uid(user)));
        break;
      case "ready":
        out = codeOf(m.setReady(uid(user), rand() < 0.9));
        break;
      case "chef":
        out = codeOf(m.setChef(uid(user), pick([...CHEFS, "banana"])));
        break;
      case "level":
        out = codeOf(m.setLevel(actor(), pick(["night-market", "starter-kitchen", "moon-base"])));
        break;
      case "start":
        out = codeOf(m.start(actor()));
        break;
      case "restart":
        out = codeOf(m.restart(actor()));
        break;
      case "back":
        out = codeOf(m.backToLobby(actor()));
        break;
      case "markPlaying":
        m.markPlaying(someCode());
        break;
      case "markResults":
        m.markResults(someCode());
        break;
      case "connect":
        out = m.connect(uid(user)) === undefined ? "none" : "room";
        break;
      case "disconnect":
        m.disconnect(uid(user));
        break;
      case "advance":
        clock.advance(pick(ADVANCES));
        break;
    }
    if (out !== "") seen.add(`${op}:${out}`);
    for (const r of live()) seen.add(`phase:${r.phase}`);
    check();
    advancing = false;
    if (violations.length > 0) break;
  }
  expect(violations).toEqual([]);
  m.closeAll();
  expect(clock.pendingTimers(), `seed ${seed}: closeAll`).toBe(0);
}

describe("randomised runs", () => {
  it("keep the index, the rooms and the timers in agreement over 30 seeded runs", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) fuzz(seed, 500, seen);
    const required = [
      "create:ok",
      "create:already_in_room",
      "join:ok",
      "join:room_not_found",
      "join:room_full",
      "join:match_in_progress",
      "join:already_in_room",
      "leave:ok",
      "start:ok",
      "start:players_not_ready",
      "restart:ok",
      "back:ok",
      "connect:room",
      "phase:countdown",
      "phase:playing",
      "phase:results",
      "removed:left",
      "removed:slot_expired",
      "removed:dropped_after_match",
      "timer:hold",
      "timer:host",
      "timer:idle",
      "timer:empty",
      "closed:empty-at-once",
    ];
    expect(required.filter((k) => !seen.has(k))).toEqual([]);
  });
});
