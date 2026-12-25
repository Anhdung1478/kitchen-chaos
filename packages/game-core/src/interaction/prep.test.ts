import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { checkInvariants, createItem, getItem, moveItem, stationOf } from "../items";
import { isWalkableTile } from "../level";
import type { MatchState, Slot } from "../match";
import { stateDigest } from "../testing/digest";
import { useFixtureContent } from "../testing/content";
import { ingredientInit, putOn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { dropEmbers, eruptionOf, fireAt, LEVEL_QUIET_VOLCANO } from "../testing/volcano";
import { startPlaying } from "../testing/run";
import { resolvePrep } from "./prep";

useFixtureContent();

// LEVEL_KITCHEN, slots [0, 1]. Boards 9 (1,3) and 13 (1,4); counter 10 (4,3); sink 20; extinguisher item 4.
const BOARD = 9;
const BOARD_2 = 13;
const COUNTER = 10;
const SINK = 20;

/** One tick: reset every activity, then resolvePrep for each slot in order. */
function tick(
  state: MatchState,
  preps: Record<number, boolean>,
  events: GameEvent[],
  sound = true,
): void {
  for (const p of state.players) p.activity = { chopping: false, washing: false, spraying: false };
  for (const p of state.players) resolvePrep(state, p.slot, preps[p.slot] ?? false, events);
  if (sound) expect(checkInvariants(state)).toEqual([]);
}

function run(state: MatchState, n: number, preps: Record<number, boolean>, ev: GameEvent[]): void {
  for (let i = 0; i < n; i++) tick(state, preps, ev);
}

function activity(state: MatchState, slot: Slot) {
  const p = state.players.find((q) => q.slot === slot);
  if (p === undefined) throw new Error("no player");
  return p.activity;
}

function holdExtinguisher(state: MatchState, slot: Slot): void {
  moveItem(state, 4, { kind: "held", slot });
}

function holdPlate(state: MatchState, slot: Slot): void {
  stationOf(state, 7).clean -= 1;
  createItem(state, { kind: "container", def: "plate", home: 7, loc: { kind: "held", slot } });
}

function burn(state: MatchState, id: number): void {
  stationOf(state, id).fire = { spreadTicks: 0, sprayTicks: 0 };
}

describe("resolvePrep: chopping", () => {
  it("chops a raw carrot in 90 ticks of prep, flagging every tick", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    const ev: GameEvent[] = [];
    for (let i = 0; i < 90; i++) {
      tick(s, { 0: true }, ev);
      expect(activity(s, 0).chopping).toBe(true);
    }
    expect(carrot.state).toBe("chopped");
    expect(ev).toEqual([{ e: "chopDone", itemId: carrot.id }]);
  });

  it("does nothing without prep", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    const before = stateDigest(s);
    const ev: GameEvent[] = [];
    run(s, 30, { 0: false }, ev);
    expect(carrot.progressTicks).toBe(0);
    expect(activity(s, 0).chopping).toBe(false);
    expect(stateDigest(s)).toBe(before);
    expect(ev).toEqual([]);
  });

  it("does nothing for a chef holding a plate", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    holdPlate(s, 0);
    const before = stateDigest(s);
    const ev: GameEvent[] = [];
    run(s, 30, { 0: true }, ev);
    expect(carrot.progressTicks).toBe(0);
    expect(activity(s, 0)).toEqual({ chopping: false, washing: false, spraying: false });
    expect(stateDigest(s)).toBe(before);
    expect(ev).toEqual([]);
  });

  it("does nothing for a slot that is not present", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    const p = s.players[0];
    if (p === undefined) throw new Error("setup");
    p.present = false;
    run(s, 5, { 0: true }, []);
    expect(carrot.progressTicks).toBe(0);
  });

  it("gives one board to the first slot only", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    placeChef(s, 1, 1.5, 2.5, 64);
    const ev: GameEvent[] = [];
    for (let i = 1; i <= 10; i++) {
      tick(s, { 0: true, 1: true }, ev);
      expect(carrot.progressTicks).toBe(i);
      expect(activity(s, 0).chopping).toBe(true);
      expect(activity(s, 1).chopping).toBe(false);
    }
  });

  it("lets slot 1 chop when slot 0 is not pressing Space", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    placeChef(s, 1, 1.5, 2.5, 64);
    run(s, 3, { 0: false, 1: true }, []);
    expect(carrot.progressTicks).toBe(3);
    expect(activity(s, 1).chopping).toBe(true);
  });

  it("chops two different boards at once", () => {
    const s = newMatch();
    const a = putOn(s, BOARD, ingredientInit("carrot"));
    const b = putOn(s, BOARD_2, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    placeChef(s, 1, 2.5, 4.5, 128);
    tick(s, { 0: true, 1: true }, []);
    expect(a.progressTicks).toBe(1);
    expect(b.progressTicks).toBe(1);
    expect(activity(s, 0).chopping).toBe(true);
    expect(activity(s, 1).chopping).toBe(true);
  });

  it("does not chop a burning board", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    burn(s, BOARD);
    placeChef(s, 0, 2.5, 3.5, 128);
    run(s, 5, { 0: true }, []);
    expect(carrot.progressTicks).toBe(0);
    expect(activity(s, 0).chopping).toBe(false);
  });
});

describe("resolvePrep: one worker per station, edge cases", () => {
  it("is not fooled by a floor item that comes to lie in the earlier chopper's cone", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    placeChef(s, 1, 1.5, 2.5, 64);
    for (const p of s.players) p.activity = { chopping: false, washing: false, spraying: false };
    const ev: GameEvent[] = [];
    resolvePrep(s, 0, true, ev);
    expect(carrot.progressTicks).toBe(1);
    // Play puts nothing on the floor, but the state can hold it: right in front of slot 0, nearer than the
    // board, before slot 1's own prep runs.
    putOnFloor(s, 2, 3, ingredientInit("onion"));
    resolvePrep(s, 1, true, ev);
    expect(carrot.progressTicks).toBe(1);
    expect(activity(s, 0).chopping).toBe(true);
    expect(activity(s, 1).chopping).toBe(false);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("is not blocked by an absent earlier slot with a stale flag", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    placeChef(s, 0, 2.5, 3.5, 128);
    placeChef(s, 1, 1.5, 2.5, 64);
    const p0 = s.players[0];
    if (p0 === undefined) throw new Error("setup");
    p0.present = false;
    p0.activity.chopping = true;
    resolvePrep(s, 1, true, []);
    expect(carrot.progressTicks).toBe(1);
    expect(activity(s, 1).chopping).toBe(true);
  });

  it("lets the second slot find the board chopped when the first completed it", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"), {
      progressVia: "chop",
      progressTicks: 89,
    });
    placeChef(s, 0, 2.5, 3.5, 128);
    placeChef(s, 1, 1.5, 2.5, 64);
    const ev: GameEvent[] = [];
    tick(s, { 0: true, 1: true }, ev);
    expect(carrot.state).toBe("chopped");
    expect(carrot.progressTicks).toBe(0);
    expect(ev).toEqual([{ e: "chopDone", itemId: carrot.id }]);
    expect(activity(s, 1).chopping).toBe(false);
  });
});

describe("resolvePrep: washing", () => {
  function sinkSetup(): MatchState {
    const s = newMatch();
    stationOf(s, 7).clean = 0;
    stationOf(s, SINK).dirtyPlates = 3;
    return s;
  }

  it("washes at a sink with dirty dishes, one worker per tick", () => {
    const s = sinkSetup();
    placeChef(s, 0, 2.5, 6.5, 64);
    placeChef(s, 1, 2.2, 6.5, 64);
    const sink = stationOf(s, SINK);
    tick(s, { 0: true, 1: true }, []);
    expect(sink.workTicks).toBe(1);
    expect(activity(s, 0).washing).toBe(true);
    expect(activity(s, 1).washing).toBe(false);
  });

  it("does nothing without prep", () => {
    const s = sinkSetup();
    placeChef(s, 0, 2.5, 6.5, 64);
    const before = stateDigest(s);
    run(s, 10, { 0: false }, []);
    expect(stateDigest(s)).toBe(before);
  });

  it("does nothing while holding an item", () => {
    const s = sinkSetup();
    placeChef(s, 0, 2.5, 6.5, 64);
    createItem(s, { ...ingredientInit("carrot"), loc: { kind: "held", slot: 0 } });
    const ev: GameEvent[] = [];
    run(s, 10, { 0: true }, ev);
    expect(stationOf(s, SINK).workTicks).toBe(0);
    expect(activity(s, 0).washing).toBe(false);
    expect(ev).toEqual([]);
  });

  it("emits no interactRejected while washing", () => {
    const s = sinkSetup();
    placeChef(s, 0, 2.5, 6.5, 64);
    const ev: GameEvent[] = [];
    run(s, 150, { 0: true }, ev);
    expect(ev).toEqual([{ e: "washDone", stationId: SINK }]);
    expect(ev.some((e) => e.e === "interactRejected")).toBe(false);
  });

  it("flags nothing at an empty sink", () => {
    const s = newMatch();
    placeChef(s, 0, 2.5, 6.5, 64);
    tick(s, { 0: true }, []);
    expect(activity(s, 0).washing).toBe(false);
  });
});

describe("resolvePrep: spraying", () => {
  it("sets spraying with no fire in range and changes nothing else", () => {
    const s = newMatch();
    holdExtinguisher(s, 0);
    placeChef(s, 0, 3.5, 3.5, 0);
    const ev: GameEvent[] = [];
    const before = stateDigest(s);
    tick(s, { 0: true }, ev);
    expect(activity(s, 0).spraying).toBe(true);
    expect(ev).toEqual([]);
    expect(ev.some((e) => e.e === "interactRejected")).toBe(false);
    activity(s, 0).spraying = false;
    expect(stateDigest(s)).toBe(before);
  });

  it("puts out a burning counter in 90 ticks", () => {
    const s = newMatch();
    holdExtinguisher(s, 0);
    burn(s, COUNTER);
    placeChef(s, 0, 3.5, 3.5, 0);
    const ev: GameEvent[] = [];
    run(s, 89, { 0: true }, ev);
    expect(stationOf(s, COUNTER).fire?.sprayTicks).toBe(89);
    expect(ev).toEqual([]);
    tick(s, { 0: true }, ev);
    expect(stationOf(s, COUNTER).fire).toBeNull();
    expect(ev).toEqual([{ e: "fireOut", stationId: COUNTER }]);
  });

  it("lets two extinguishers on one fire add 1 per tick, both flagged", () => {
    const s = newMatch();
    holdExtinguisher(s, 0);
    createItem(s, { kind: "extinguisher", def: "extinguisher", loc: { kind: "held", slot: 1 } });
    burn(s, COUNTER);
    placeChef(s, 0, 3.5, 3.5, 0);
    placeChef(s, 1, 3.5, 3.5, 0);
    // A second extinguisher breaks the one-extinguisher invariant, so the soundness check is skipped here.
    tick(s, { 0: true, 1: true }, [], false);
    expect(stationOf(s, COUNTER).fire?.sprayTicks).toBe(1);
    expect(activity(s, 0).spraying).toBe(true);
    expect(activity(s, 1).spraying).toBe(true);
  });

  it("does not spray when the item held is not an extinguisher", () => {
    const s = newMatch();
    burn(s, COUNTER);
    placeChef(s, 0, 3.5, 3.5, 0);
    holdPlate(s, 0);
    tick(s, { 0: true }, []);
    expect(stationOf(s, COUNTER).fire?.sprayTicks).toBe(0);
    expect(activity(s, 0).spraying).toBe(false);
    expect(getItem(s, 4).loc.kind).toBe("onStation");
  });
});

describe("resolvePrep: spraying a burning floor tile", () => {
  /** Tile (3,5) burns; slot 0 stands right of it with the extinguisher (item 1), facing it. */
  function burning(): MatchState {
    const s = newMatch({ level: LEVEL_QUIET_VOLCANO });
    startPlaying(s);
    dropEmbers(s, [3, 5]);
    moveItem(s, 1, { kind: "held", slot: 0 });
    placeChef(s, 0, 4.5, 5.5, 128);
    placeChef(s, 1, 3.5, 6.5, 192);
    return s;
  }

  it("puts it out in 90 ticks, with one event; the tile is walkable again", () => {
    const s = burning();
    const ev: GameEvent[] = [];
    run(s, 89, { 0: true }, ev);
    expect(fireAt(s, 3, 5)?.sprayTicks).toBe(89);
    expect(isWalkableTile(s.level, 3, 5)).toBe(false);
    expect(ev).toEqual([]);
    tick(s, { 0: true }, ev);
    expect(eruptionOf(s).fires).toEqual([]);
    expect(isWalkableTile(s.level, 3, 5)).toBe(true);
    expect(ev).toEqual([{ e: "floorFireOut", x: 3, y: 5, sprayed: true }]);
    expect(activity(s, 0).spraying).toBe(true);
  });

  it("keeps the count when the chef stops", () => {
    const s = burning();
    run(s, 40, { 0: true }, []);
    run(s, 100, { 0: false }, []);
    expect(fireAt(s, 3, 5)?.sprayTicks).toBe(40);
    run(s, 50, { 0: true }, []);
    expect(fireAt(s, 3, 5)).toBeNull();
  });

  it("counts two chefs on one tile once per tick", () => {
    const s = burning();
    createItem(s, { kind: "extinguisher", def: "extinguisher", loc: { kind: "held", slot: 1 } });
    const ev: GameEvent[] = [];
    for (let i = 0; i < 89; i++) tick(s, { 0: true, 1: true }, ev, false);
    expect(fireAt(s, 3, 5)?.sprayTicks).toBe(89);
    expect(activity(s, 1).spraying).toBe(true);
    tick(s, { 0: true, 1: true }, ev, false);
    expect(ev).toEqual([{ e: "floorFireOut", x: 3, y: 5, sprayed: true }]);
  });

  it("lets two chefs spray two tiles at once", () => {
    const s = burning();
    dropEmbers(s, [3, 4]);
    placeChef(s, 0, 4.5, 5.5, 128);
    placeChef(s, 1, 4.5, 4.5, 128);
    createItem(s, { kind: "extinguisher", def: "extinguisher", loc: { kind: "held", slot: 1 } });
    tick(s, { 0: true, 1: true }, [], false);
    expect(fireAt(s, 3, 5)?.sprayTicks).toBe(1);
    expect(fireAt(s, 3, 4)?.sprayTicks).toBe(1);
  });

  it("sprays a burning station before a tile at the same angle and distance", () => {
    const s = burning();
    stationOf(s, 11).fire = { spreadTicks: 0, sprayTicks: 0 }; // counter (2,4)
    dropEmbers(s, [2, 6]);
    placeChef(s, 0, 3.5, 5.5, 128); // inside the fire tile: only the geometry counts here
    eruptionOf(s).fires = eruptionOf(s).fires.filter((f) => f.y === 6);
    tick(s, { 0: true }, []);
    expect(stationOf(s, 11).fire?.sprayTicks).toBe(1);
    expect(fireAt(s, 2, 6)?.sprayTicks).toBe(0);
  });

  it("does nothing for a chef who is out", () => {
    const s = burning();
    const p = s.players[0];
    if (p === undefined) throw new Error("setup");
    p.outUntilTick = s.tick + 10;
    run(s, 5, { 0: true }, []);
    expect(fireAt(s, 3, 5)?.sprayTicks).toBe(0);
    expect(activity(s, 0).spraying).toBe(false);
  });
});
