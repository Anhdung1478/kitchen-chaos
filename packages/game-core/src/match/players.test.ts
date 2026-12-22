import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { input, newMatch } from "../testing/match";
import { queueInput, takeTickInputs } from "./inputQueue";
import { getPlayer, removePlayer, setPlayerConnected } from "./players";
import type { MatchState, PlayerState, Slot } from "./types";

useFixtureContent();

/** A deep copy of plain JSON data (the package's lib has no structuredClone). */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function player(state: MatchState, slot: Slot): PlayerState {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p;
}

/** Playing at tick 200; slot 1 has queued seqs 1–4, of which 1 and 2 were applied (ack 2). */
function midMatch(): MatchState {
  const s = newMatch();
  s.phase = "playing";
  s.tick = 200;
  const q = player(s, 1).input;
  for (let seq = 1; seq <= 4; seq++) queueInput(s, 1, input(seq, { mx: 1 }));
  takeTickInputs(q); // takes 1 and 2
  q.ackSeq = 2;
  return s;
}

describe("setPlayerConnected", () => {
  it("disconnect: queue cleared, lastQueuedSeq = ackSeq, disconnectedAtTick = tick, playerLeft", () => {
    const s = midMatch();
    const p = player(s, 1);
    const body = clone(p.body);
    expect(p.input.queue.map((m) => m.seq)).toEqual([3, 4]);
    setPlayerConnected(s, 1, false);
    expect(p.connected).toBe(false);
    expect(p.present).toBe(true);
    expect(p.input.queue).toEqual([]);
    expect(p.input.lastQueuedSeq).toBe(2);
    expect(p.input.ackSeq).toBe(2);
    expect(p.disconnectedAtTick).toBe(200);
    expect(p.body).toEqual(body);
    expect(s.pendingEvents).toEqual([{ e: "playerLeft", slot: 1 }]);
  });

  it("disconnect makes the input neutral (ruling): lastMx, lastMy 0 and lastPrep false; reconnect resets nothing more", () => {
    const s = midMatch();
    const q = player(s, 1).input;
    Object.assign(q, {
      lastMx: 1,
      lastMy: -0.5,
      lastPrep: true,
      ticksSinceReceived: 3,
      credits: 7,
    });
    setPlayerConnected(s, 1, false);
    expect(q).toMatchObject({ lastMx: 0, lastMy: 0, lastPrep: false });
    expect(q).toMatchObject({ ticksSinceReceived: 3, credits: 7, ackSeq: 2 });
    const before = clone(q);
    setPlayerConnected(s, 1, true);
    expect(q).toEqual(before);
    expect(takeTickInputs(q)).toStrictEqual([
      { input: { seq: 2, mx: 0, my: 0, prep: false }, real: false },
    ]);
  });

  it("a second disconnect adds nothing and keeps the first tick", () => {
    const s = midMatch();
    setPlayerConnected(s, 1, false);
    s.tick = 250;
    setPlayerConnected(s, 1, false);
    expect(s.pendingEvents).toEqual([{ e: "playerLeft", slot: 1 }]);
    expect(player(s, 1).disconnectedAtTick).toBe(200);
  });

  it("reconnect: connected, disconnectedAtTick null, playerBack; a second reconnect adds nothing", () => {
    const s = midMatch();
    setPlayerConnected(s, 1, false);
    setPlayerConnected(s, 1, true);
    setPlayerConnected(s, 1, true);
    expect(player(s, 1)).toMatchObject({ connected: true, disconnectedAtTick: null });
    expect(s.pendingEvents).toEqual([
      { e: "playerLeft", slot: 1 },
      { e: "playerBack", slot: 1 },
    ]);
  });

  it("a connection that takes over a live one starts the input again at ack + 1, with no event", () => {
    const s = midMatch();
    const p = player(s, 1);
    Object.assign(p.input, { lastMx: 1, lastMy: -0.5, lastPrep: true });
    const before = clone(p);
    const other = clone(player(s, 0));
    setPlayerConnected(s, 1, true);
    // The budget and the ack stay, so taking over again and again gains nothing.
    expect(p).toEqual({
      ...before,
      input: {
        ...before.input,
        queue: [],
        lastQueuedSeq: 2,
        lastMx: 0,
        lastMy: 0,
        lastPrep: false,
      },
    });
    expect(player(s, 0)).toEqual(other);
    expect(s.pendingEvents).toEqual([]);
    queueInput(s, 1, input(3, { my: 1 }));
    expect(p.input.queue.map((m) => [m.seq, m.my])).toEqual([[3, 1]]);
  });

  it("does nothing for a removed player or a slot not in the match", () => {
    const s = midMatch();
    removePlayer(s, 0);
    s.pendingEvents.length = 0;
    const before = clone(s.players);
    setPlayerConnected(s, 0, false);
    setPlayerConnected(s, 0, true);
    setPlayerConnected(s, 3, false);
    expect(s.players).toEqual(before);
    expect(s.pendingEvents).toEqual([]);
  });

  it("works during the countdown too; events keep their call order", () => {
    const s = newMatch({ slots: [0, 1, 2] });
    setPlayerConnected(s, 2, false);
    setPlayerConnected(s, 0, false);
    setPlayerConnected(s, 2, true);
    expect(s.pendingEvents).toEqual([
      { e: "playerLeft", slot: 2 },
      { e: "playerLeft", slot: 0 },
      { e: "playerBack", slot: 2 },
    ]);
    expect(player(s, 0).disconnectedAtTick).toBe(0);
  });
});

describe("removePlayer", () => {
  it("a connected player: present false, connected false, queue cleared, playerLeft; the body stays", () => {
    const s = midMatch();
    const p = player(s, 1);
    const body = clone(p.body);
    removePlayer(s, 1);
    expect(p).toMatchObject({ present: false, connected: false });
    expect(p.input.queue).toEqual([]);
    expect(p.body).toEqual(body);
    expect(s.pendingEvents).toEqual([{ e: "playerLeft", slot: 1 }]);
    expect(player(s, 0)).toMatchObject({ present: true, connected: true });
  });

  it("a disconnected player: present false, no new event", () => {
    const s = midMatch();
    setPlayerConnected(s, 1, false);
    removePlayer(s, 1);
    expect(player(s, 1)).toMatchObject({ present: false, connected: false });
    expect(s.pendingEvents).toEqual([{ e: "playerLeft", slot: 1 }]);
  });

  it("removing twice, or a slot not in the match, changes nothing", () => {
    const s = midMatch();
    removePlayer(s, 1);
    const before = clone(s.players);
    removePlayer(s, 1);
    removePlayer(s, 3);
    expect(s.players).toEqual(before);
    expect(s.pendingEvents).toEqual([{ e: "playerLeft", slot: 1 }]);
  });

  it("a removed player stays in players, in slot order", () => {
    const s = newMatch({ slots: [0, 1, 2] });
    removePlayer(s, 1);
    expect(s.players.map((p) => [p.slot, p.present])).toEqual([
      [0, true],
      [1, false],
      [2, true],
    ]);
  });
});

describe("getPlayer", () => {
  it("returns the player object itself, present or removed, and null for a slot not in the match", () => {
    const s = newMatch({ slots: [0, 2] });
    expect(getPlayer(s, 2)).toBe(s.players[1]);
    removePlayer(s, 2);
    expect(getPlayer(s, 2)?.present).toBe(false);
    expect(getPlayer(s, 1)).toBeNull();
    expect(getPlayer(s, 3)).toBeNull();
  });
});
