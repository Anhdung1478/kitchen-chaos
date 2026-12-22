import type { InputMsg } from "@kc/shared";
import { INPUT_CREDITS_MAX } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { resolveChefPushes, stepMovement, TICK_DT, toMoveInput, type ChefBody } from "../physics";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { ingredientInit, putOn } from "../testing/items";
import { input, newMatch, placeChef } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import { queueInput } from "./inputQueue";
import { getPlayer, removePlayer, setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
import type { MatchState, PlayerState, Slot } from "./types";

useFixtureContent();

function player(state: MatchState, slot: Slot): PlayerState {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p;
}

function body(state: MatchState, slot: Slot): ChefBody {
  return player(state, slot).body;
}

/** A copy of the chef's body stepped with the given moves, one stepMovement each. */
function stepped(
  state: MatchState,
  from: ChefBody,
  ...moves: Pick<InputMsg, "mx" | "my" | "dash">[]
): ChefBody {
  const copy = { ...from };
  for (const m of moves) stepMovement(copy, toMoveInput(m), state.level.world, TICK_DT);
  return copy;
}

const AT_REST = { vx: 0, vy: 0 };

/** Walks the chef for n ticks, one input each. */
function walk(state: MatchState, slot: Slot, n: number, mx: number): void {
  for (let i = 0; i < n; i++) {
    feed(state, slot, { mx });
    tickMatch(state, TICK_DT);
  }
}

describe("phases", () => {
  it("counts down 3, 2, 1 at ticks 1, 61 and 121 and starts play at tick 181", () => {
    const s = newMatch();
    expect(tickMatch(s, TICK_DT)).toEqual([{ e: "countdown", n: 3 }]);
    for (let t = 2; t <= 60; t++) expect(tickMatch(s, TICK_DT)).toEqual([]);
    expect(tickMatch(s, TICK_DT)).toEqual([{ e: "countdown", n: 2 }]);
    expect(s.tick).toBe(61);
    runTicks(s, 59);
    expect(tickMatch(s, TICK_DT)).toEqual([{ e: "countdown", n: 1 }]);
    expect(s.tick).toBe(121);
    runTicks(s, 59);
    expect(s.phase).toBe("countdown");
    const events = tickMatch(s, TICK_DT);
    expect(s.tick).toBe(181);
    expect(events).toContainEqual({ e: "countdown", n: 0 });
    expect(s.phase).toBe("playing");
  });

  it("finishes LEVEL_OPEN at tick 481 and does nothing afterwards", () => {
    const s = newMatch({ level: LEVEL_OPEN });
    expect(s.endsAtTick).toBe(481);
    runTicks(s, 480);
    expect(s.phase).toBe("playing");
    tickMatch(s, TICK_DT);
    expect(s.tick).toBe(481);
    expect(s.phase).toBe("finished");
    setPlayerConnected(s, 1, false); // a pending event, never returned once finished
    expect(tickMatch(s, TICK_DT)).toEqual([]);
    expect(tickMatch(s, TICK_DT)).toEqual([]);
    expect(s.tick).toBe(481);
  });

  it("moves nobody on the finishing tick", () => {
    const s = newMatch({ level: LEVEL_OPEN });
    runTicks(s, 470);
    feed(s, 0, { mx: 1 });
    runTicks(s, 9);
    expect(s.tick).toBe(479);
    tickMatch(s, TICK_DT); // 480: still playing, the chef keeps going
    const at480 = { ...body(s, 0) };
    expect(at480.vx).toBeGreaterThan(0);
    tickMatch(s, TICK_DT); // 481: finished
    expect(body(s, 0)).toEqual(at480);
  });

  it("throws for a dt other than TICK_DT, before changing anything", () => {
    const s = newMatch();
    expect(() => tickMatch(s, 1 / 30)).toThrow(/TICK_DT/);
    expect(s.tick).toBe(0);
  });

  it("ignores inputs and moves no body during the countdown", () => {
    const s = newMatch();
    const p = player(s, 0);
    p.body.vx = 3; // even a body with speed stays put: no player step runs before play
    const before = { ...p.body };
    for (let t = 0; t < 180; t++) {
      feed(s, 0, { mx: 1 });
      tickMatch(s, TICK_DT);
    }
    expect(s.tick).toBe(180);
    expect(p.body).toEqual(before);
    expect(p.input.queue).toEqual([]);
    expect(p.input.lastQueuedSeq).toBe(0);
    expect(p.input.ackSeq).toBe(0);
  });
});

describe("start of play (inputs count only from startsAtTick)", () => {
  it("ignores an input before tick 181 and applies one queued after it in tick 182", () => {
    const s = newMatch();
    runTicks(s, 180);
    const p = player(s, 0);
    queueInput(s, 0, input(1, { mx: 1 }));
    expect(p.input.queue).toEqual([]);
    expect(p.input.lastQueuedSeq).toBe(0);

    const before0 = { ...body(s, 0) };
    const before1 = { ...body(s, 1) };
    tickMatch(s, TICK_DT);
    expect(s.tick).toBe(181);
    expect(s.phase).toBe("playing");
    expect(body(s, 0)).toEqual(before0);
    expect(body(s, 1)).toEqual(before1);

    queueInput(s, 0, input(1, { mx: 1 }));
    expect(p.input.queue).toHaveLength(1);
    const expected = stepped(s, before0, { mx: 1, my: 0 });
    tickMatch(s, TICK_DT);
    expect(s.tick).toBe(182);
    expect(body(s, 0)).toEqual(expected);
    expect(body(s, 0).x).toBeGreaterThan(before0.x);
    expect(p.input.ackSeq).toBe(1);
  });
});

describe("input consumption and acknowledgement", () => {
  it("applies one fed input in the next tick and acknowledges it", () => {
    const s = newMatch();
    startPlaying(s);
    const expected = stepped(s, body(s, 0), { mx: 1, my: 0 });
    feed(s, 0, { mx: 1 });
    tickMatch(s, TICK_DT);
    expect(body(s, 0)).toEqual(expected);
    expect(player(s, 0).input.ackSeq).toBe(1);
  });

  it("a chef whose next input is late waits, speed and dash included, and goes on with that input", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    feed(s, 0, { mx: 1, dash: true });
    tickMatch(s, TICK_DT);
    const waiting = { ...p.body };
    runTicks(s, 5);
    expect(p.body).toEqual(waiting);
    expect(p.input.ackSeq).toBe(1);
    const expected = stepped(s, waiting, { mx: 1, my: 0 });
    feed(s, 0, { mx: 1 });
    tickMatch(s, TICK_DT);
    expect(p.body).toEqual(expected);
    expect(p.input.ackSeq).toBe(2);
  });

  it("brakes from the tick ticksSinceReceived reaches 15 and is at rest within 7 more, for a credit a step", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    walk(s, 0, 10, 1);
    const waiting = { ...p.body };
    runTicks(s, 13);
    expect(p.input.ticksSinceReceived).toBe(14);
    expect(p.body).toEqual(waiting);
    p.input.credits = 5;
    const expected = stepped(s, waiting, { mx: 0, my: 0 });
    tickMatch(s, TICK_DT);
    expect(p.body).toEqual(expected);
    expect(p.input.credits).toBe(5); // the tick's credit paid for the step
    runTicks(s, 6);
    expect(p.body).toMatchObject(AT_REST);
    expect(p.input.credits).toBe(5);
    const x = p.body.x;
    runTicks(s, 30);
    expect(p.body.x).toBe(x);
    expect(p.input.credits).toBe(INPUT_CREDITS_MAX); // at rest it saves again
  });

  it("acknowledges a burst of 6 as 2, 4, 5, 6 and applies each input in order", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    const mxs = [1, 0.5, -1, 0.25, 1, -0.5];
    for (const mx of mxs) feed(s, 0, { mx });
    const expected = stepped(s, p.body, { mx: 1, my: 0 }, { mx: 0.5, my: 0 });
    tickMatch(s, TICK_DT);
    expect(p.body).toEqual(expected);
    expect(p.input.ackSeq).toBe(2);
    tickMatch(s, TICK_DT);
    expect(p.input.ackSeq).toBe(4);
    tickMatch(s, TICK_DT);
    expect(p.input.ackSeq).toBe(5);
    tickMatch(s, TICK_DT);
    expect(p.input.ackSeq).toBe(6);
    tickMatch(s, TICK_DT);
    expect(p.input.ackSeq).toBe(6);
  });

  it("keeps the acknowledgement through a gap and resumes with the next input", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    feed(s, 0, { mx: 1 });
    tickMatch(s, TICK_DT);
    runTicks(s, 20);
    expect(p.input.ackSeq).toBe(1);
    feed(s, 0, { my: 1 });
    tickMatch(s, TICK_DT);
    expect(p.input.ackSeq).toBe(2);
    expect(p.body.vy).toBeGreaterThan(0);
  });

  it("goes on chopping while the next input is late, and stops once nothing came for 15 ticks", () => {
    const s = newMatch();
    startPlaying(s);
    placeChef(s, 0, 1.5, 2.5, 64); // facing board 9
    const carrot = putOn(s, 9, ingredientInit("carrot"));
    feed(s, 0, { prep: true });
    tickMatch(s, TICK_DT);
    expect(carrot.progressTicks).toBe(1);
    runTicks(s, 30);
    expect(carrot.progressTicks).toBe(14); // one per tick, up to the 14th since the input
    expect(player(s, 0).activity.chopping).toBe(false);
  });

  it("remembers the prep of the last applied input", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    feed(s, 0, { mx: -1, my: 0.5, prep: true, interact: true });
    tickMatch(s, TICK_DT);
    expect(p.input).toMatchObject({ ackSeq: 1, lastPrep: true });
    runTicks(s, 20); // stale: it stops working, but the field stays
    expect(p.input).toMatchObject({ ackSeq: 1, lastPrep: true });
    feed(s, 0, { prep: false });
    tickMatch(s, TICK_DT);
    expect(p.input).toMatchObject({ ackSeq: 2, lastPrep: false });
  });

  it("ignores an input fed later with seq ≤ ackSeq", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    feed(s, 0, { mx: 1 });
    tickMatch(s, TICK_DT);
    queueInput(s, 0, input(1, { mx: -1 }));
    queueInput(s, 0, input(0, { mx: -1 }));
    expect(p.input.queue).toEqual([]);
    const before = { ...p.body };
    tickMatch(s, TICK_DT);
    expect(p.body).toEqual(before);
    expect(p.input.ackSeq).toBe(1);
  });
});

describe("budget", () => {
  const CORRIDOR = withLevel(LEVEL_OPEN, {
    id: "fx-corridor",
    durationSeconds: 60,
    grid: [
      "#".repeat(50),
      `#1${".".repeat(47)}#`,
      `#3${".".repeat(46)}4#`,
      `#2${".".repeat(47)}#`,
      "#".repeat(50),
    ],
  });

  it("accepts at most 312 inputs in 300 ticks at 2 per tick; the lead is at most 12 steps", () => {
    const s = newMatch({ level: CORRIDOR });
    startPlaying(s);
    const fast = player(s, 0);
    const steady = player(s, 1);
    expect(fast.body.x).toBe(steady.body.x);
    let accepted = 0;
    for (let t = 0; t < 300; t++) {
      for (let k = 0; k < 2; k++) {
        const msg = feed(s, 0, { mx: 1 });
        if (fast.input.lastQueuedSeq === msg.seq) accepted += 1;
      }
      feed(s, 1, { mx: 1 });
      tickMatch(s, TICK_DT);
    }
    expect(accepted).toBeLessThanOrEqual(312);
    expect(accepted).toBeGreaterThan(300);
    expect(steady.input.ackSeq).toBe(300);
    expect(fast.body.x - steady.body.x).toBeLessThanOrEqual((12 * 4.2) / 60 + 1e-9);
    expect(fast.body.x).toBeGreaterThan(steady.body.x);
  });
});

describe("connection", () => {
  it("refills the budget of every present player, connected or not", () => {
    const s = newMatch();
    startPlaying(s);
    setPlayerConnected(s, 1, false);
    const q = player(s, 1).input;
    q.credits = 0;
    const since = q.ticksSinceReceived;
    tickMatch(s, TICK_DT);
    expect(q.credits).toBe(1);
    expect(q.ticksSinceReceived).toBe(since + 1);
  });

  it("stops a chef the tick it disconnects, at rest within 7, and still after returning", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    walk(s, 0, 10, 1);
    expect(p.body.vx).toBeCloseTo(4.2, 12);
    setPlayerConnected(s, 0, false);
    const expected = stepped(s, p.body, { mx: 0, my: 0 });
    tickMatch(s, TICK_DT);
    expect(p.body).toEqual(expected); // neutral from the very next tick
    runTicks(s, 6);
    expect(p.body).toMatchObject(AT_REST);
    const still = { ...p.body };
    runTicks(s, 30);
    expect(p.body).toEqual(still);
    setPlayerConnected(s, 0, true);
    runTicks(s, 60);
    expect(p.body).toEqual(still);
    expect(p.input.ackSeq).toBe(10);
  });

  it("gives a disconnected chef no input whatever its queue holds", () => {
    const s = newMatch();
    startPlaying(s);
    const p = player(s, 0);
    setPlayerConnected(s, 0, false);
    // Not reachable through queueInput; proves the queue is not consulted while disconnected.
    p.input.queue.push(input(1, { mx: 1 }));
    p.input.ticksSinceReceived = 0;
    const before = { ...p.body };
    runTicks(s, 10);
    expect(p.body).toEqual(before);
    expect(p.input.ackSeq).toBe(0);
    expect(p.input.queue).toHaveLength(1);
  });

  it("returns the events queued by setPlayerConnected from the next tick, first", () => {
    const s = newMatch();
    setPlayerConnected(s, 1, false);
    expect(tickMatch(s, TICK_DT)).toEqual([
      { e: "playerLeft", slot: 1 },
      { e: "countdown", n: 3 },
    ]);
    expect(s.pendingEvents).toEqual([]);
    startPlaying(s);
    setPlayerConnected(s, 1, true);
    expect(tickMatch(s, TICK_DT)).toEqual([{ e: "playerBack", slot: 1 }]);
    expect(tickMatch(s, TICK_DT)).toEqual([]);
  });

  it("never moves a removed chef, and nobody is pushed by it", () => {
    const s = newMatch();
    startPlaying(s);
    removePlayer(s, 1);
    const removed = { ...body(s, 1) };
    placeChef(s, 0, removed.x + 0.1, removed.y, 0);
    const before = { ...body(s, 0) };
    tickMatch(s, TICK_DT);
    expect(body(s, 0)).toEqual(before);
    feed(s, 0, { mx: -1 });
    runTicks(s, 30);
    expect(body(s, 1)).toEqual(removed);
  });

  it("does not step a chef removed while moving, not even on the next tick", () => {
    const s = newMatch();
    startPlaying(s);
    walk(s, 1, 10, -1);
    expect(body(s, 1).vx).toBeCloseTo(-4.2, 12);
    removePlayer(s, 1);
    const removed = { ...body(s, 1) };
    tickMatch(s, TICK_DT);
    expect(body(s, 1)).toEqual(removed);
    runTicks(s, 10);
    expect(body(s, 1)).toEqual(removed);
  });
});

describe("activity", () => {
  it("resets every present player's activity to all false each playing tick", () => {
    const s = newMatch();
    startPlaying(s);
    for (const p of s.players) p.activity = { chopping: true, washing: true, spraying: true };
    tickMatch(s, TICK_DT);
    for (const p of s.players) {
      expect(p.activity).toEqual({ chopping: false, washing: false, spraying: false });
    }
  });
});

describe("chef pushes", () => {
  it("pushes two chefs 0.2 apart symmetrically away from each other", () => {
    const s = newMatch({ level: LEVEL_OPEN });
    startPlaying(s);
    placeChef(s, 0, 2.4, 1.5, 0);
    placeChef(s, 1, 2.6, 1.5, 0);
    tickMatch(s, TICK_DT);
    const a = body(s, 0);
    const b = body(s, 1);
    // overlap 0.7 − 0.2 = 0.5; each chef moves 0.5 × chefPushFraction 0.5 / 2 = 0.125.
    expect(a.x).toBeCloseTo(2.275, 12);
    expect(b.x).toBeCloseTo(2.725, 12);
    expect((a.x + b.x) / 2).toBeCloseTo(2.5, 12);
    expect([a.y, b.y]).toEqual([1.5, 1.5]);
    expect(b.x - a.x).toBeGreaterThan(0.2);
  });

  it("pushes once every chef has taken its step, in slot order", () => {
    const s = newMatch({ level: LEVEL_OPEN });
    startPlaying(s);
    placeChef(s, 0, 1.9, 1.5, 0);
    placeChef(s, 1, 2.6, 1.5, 0);
    body(s, 0).vx = 4.2;
    body(s, 1).vx = -4.2;
    const a = stepped(s, body(s, 0), { mx: 1, my: 0 });
    const b = stepped(s, body(s, 1), { mx: -1, my: 0 });
    resolveChefPushes([a, b], s.level.world);
    feed(s, 0, { mx: 1 });
    feed(s, 1, { mx: -1 });
    tickMatch(s, TICK_DT);
    expect(body(s, 0)).toEqual(a);
    expect(body(s, 1)).toEqual(b);
    expect((a.x + b.x) / 2).toBeCloseTo(2.25, 12); // symmetric: the midpoint stays put
  });

  it("resolves a 3-chef pile-up in slot order, whatever order the players were given in", () => {
    const s = newMatch({ level: LEVEL_OPEN, slots: [2, 0, 1] });
    startPlaying(s);
    expect(s.players.map((p) => p.slot)).toEqual([0, 1, 2]);
    placeChef(s, 0, 2.3, 1.5, 0);
    placeChef(s, 1, 2.5, 1.5, 0);
    placeChef(s, 2, 2.7, 1.5, 0);
    const inSlotOrder = ([0, 1, 2] as const).map((slot) => ({ ...body(s, slot) }));
    resolveChefPushes(inSlotOrder, s.level.world);
    const given = ([2, 0, 1] as const).map((slot) => ({ ...body(s, slot) }));
    resolveChefPushes(given, s.level.world);
    // The order matters for this pile-up: the given order would land elsewhere.
    expect(given.map((b) => b.x)).not.toEqual([
      inSlotOrder[2]?.x,
      inSlotOrder[0]?.x,
      inSlotOrder[1]?.x,
    ]);
    tickMatch(s, TICK_DT);
    expect([body(s, 0), body(s, 1), body(s, 2)]).toEqual(inSlotOrder);
  });

  it("pushes after every chef has moved, including a disconnected one", () => {
    const s = newMatch({ level: LEVEL_OPEN });
    startPlaying(s);
    placeChef(s, 0, 2.4, 1.5, 0);
    placeChef(s, 1, 2.6, 1.5, 0);
    setPlayerConnected(s, 1, false);
    tickMatch(s, TICK_DT);
    expect(body(s, 1).x).toBeCloseTo(2.725, 12);
    expect(body(s, 0).x).toBeCloseTo(2.275, 12);
  });
});
