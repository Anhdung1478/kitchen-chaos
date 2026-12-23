import type { GameEvent } from "@kc/shared";
import type { LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  createItem,
  getItem,
  heldItem,
  moveItem,
  stationItem,
  type Item,
} from "../items";
import type { StationInstance } from "../level";
import { getPlayer, removePlayer, setPlayerConnected, type MatchState, type Slot } from "../match";
import { tuning } from "../content";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_OPEN, LEVEL_WATER, withLevel } from "../testing/fixtures";
import { give, ingredientInit, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { LEVEL_WALKERS } from "../testing/mechanicLevels";
import { canReceiveThrown, resolveThrow, stepFlights } from "./throw";

useFixtureContent();

// LEVEL_KITCHEN initial items: 1 pot on stove 12 (8,3), 2 pan on 16, 3 steamer on 18, 4 extinguisher
// on counter 23. Plate stack 7 has 3 clean plates. LEVEL_WATER: the pot on stove 2 (7,1), board 3 (6,3).
const POT = 1;
const EXTINGUISHER = 4;

/** A level with row 1 `#1.~~~~~~.#`: a throw from (1.5, 1.5) ends over the water at range. */
const LEVEL_WATER_RUN: LevelDef = withLevel(LEVEL_OPEN, {
  id: "fx-throw-water",
  grid: [
    "###########", // y 0
    "#1.~~~~~~.#", // y 1
    "#2.......3#", // y 2
    "#4........#", // y 3
    "###########", // y 4
  ],
});

function setup(level?: LevelDef): MatchState {
  const state = newMatch(level === undefined ? undefined : { level });
  expect(checkInvariants(state)).toEqual([]);
  return state;
}

function station(state: MatchState, id: number): StationInstance {
  const s = state.level.stations[id - 1];
  if (s === undefined) throw new Error(`no station ${id}`);
  return s;
}

/** A plate taken off LEVEL_KITCHEN's plate stack 7 (keeps the plate count), held or on a station. */
function plate(state: MatchState, where: { slot: Slot } | { stationId: number }): Item {
  station(state, 7).clean -= 1;
  const loc =
    "slot" in where
      ? { kind: "held" as const, slot: where.slot }
      : { kind: "onStation" as const, stationId: where.stationId };
  return createItem(state, { kind: "container", def: "plate", home: 7, loc });
}

/** Presses Q for `slot` and checks the invariants. */
function throwFor(state: MatchState, slot: Slot = 0): GameEvent[] {
  const events: GameEvent[] = [];
  resolveThrow(state, slot, events);
  expect(checkInvariants(state)).toEqual([]);
  return events;
}

/** One stepFlights call, then the invariants. */
function step(state: MatchState): GameEvent[] {
  const events: GameEvent[] = [];
  stepFlights(state, events);
  expect(checkInvariants(state)).toEqual([]);
  return events;
}

/** Steps until item `id` is no longer flying (or is gone): the number of calls and all their events. */
function flyOut(
  state: MatchState,
  id: number,
  limit = 100,
): { calls: number; events: GameEvent[] } {
  const events: GameEvent[] = [];
  for (let calls = 1; calls <= limit; calls++) {
    events.push(...step(state));
    const item = state.items.get(id);
    if (item === undefined || item.loc.kind !== "flying") return { calls, events };
  }
  throw new Error(`item ${id} still flying after ${limit} calls`);
}

/** A raw pork held by `slot`, thrown from (x, y) facing `facing`; returns its id. */
function throwPork(
  state: MatchState,
  x: number,
  y: number,
  facing: number,
  slot: Slot = 0,
): number {
  placeChef(state, slot, x, y, facing);
  const pork = give(state, slot, ingredientInit("pork"));
  expect(throwFor(state, slot)).toEqual([{ e: "throw", slot, itemId: pork.id }]);
  return pork.id;
}

function statsOf(state: MatchState, slot: Slot) {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p.stats;
}

// ---- launch ----------------------------------------------------------------------------------

describe("resolveThrow", () => {
  it("launches a held ingredient from the chef's centre along the facing", () => {
    const state = setup();
    placeChef(state, 0, 1.5, 2.5, 0);
    const pork = give(state, 0, ingredientInit("pork"), { lastHandler: null });
    expect(throwFor(state)).toEqual([{ e: "throw", slot: 0, itemId: pork.id }]);
    expect(getItem(state, pork.id).loc).toEqual({
      kind: "flying",
      x: 1.5,
      y: 2.5,
      dirX: 1,
      dirY: 0,
      travelled: 0,
      thrower: 0,
      lastFreeTile: { x: 1, y: 2 },
    });
    expect(getItem(state, pork.id).lastHandler).toBe(0);
    expect(heldItem(state, 0)).toBeNull();
  });

  it("starts with lastFreeTile null when the chef's tile is not free floor", () => {
    const state = setup();
    placeChef(state, 0, 2.5, 2.5, 64);
    createItem(state, { ...ingredientInit("egg"), loc: { kind: "onFloor", tx: 2, ty: 2 } });
    const pork = give(state, 0, ingredientInit("pork"));
    throwFor(state);
    const loc = getItem(state, pork.id).loc;
    expect(loc).toMatchObject({ kind: "flying", dirX: 0, dirY: 1, lastFreeTile: null });
  });

  it.each([
    ["a plate", (s: MatchState) => plate(s, { slot: 0 }).id],
    [
      "a pot",
      (s: MatchState) => {
        moveItem(s, POT, { kind: "held", slot: 0 });
        return POT;
      },
    ],
    [
      "the extinguisher",
      (s: MatchState) => {
        moveItem(s, EXTINGUISHER, { kind: "held", slot: 0 });
        return EXTINGUISHER;
      },
    ],
    ["empty hands", () => null],
  ])("rejects %s with not_throwable and moves nothing", (_name, hold) => {
    const state = setup();
    placeChef(state, 0, 1.5, 2.5, 0);
    const id = hold(state);
    const before = stateDigest(state);
    expect(throwFor(state)).toEqual([{ e: "interactRejected", slot: 0, reason: "not_throwable" }]);
    expect(stateDigest(state)).toBe(before);
    if (id !== null) expect(heldItem(state, 0)?.id).toBe(id);
    expect(statsOf(state, 0).itemsThrown).toBe(0);
  });

  it("counts each throw in stats.itemsThrown of the thrower", () => {
    const state = setup();
    throwPork(state, 1.5, 2.5, 0);
    expect(statsOf(state, 0).itemsThrown).toBe(1);
    throwPork(state, 1.5, 6.5, 0);
    expect(statsOf(state, 0).itemsThrown).toBe(2);
    expect(statsOf(state, 1).itemsThrown).toBe(0);
    throwPork(state, 8.5, 2.5, 128, 1);
    expect(statsOf(state, 1).itemsThrown).toBe(1);
    expect(statsOf(state, 0).itemsThrown).toBe(2);
  });
});

// ---- flight outcomes -------------------------------------------------------------------------

describe("stepFlights", () => {
  it("advances throwSpeed / 60 per call", () => {
    const state = setup();
    const id = throwPork(state, 1.5, 2.5, 0);
    expect(step(state)).toEqual([]);
    const loc = getItem(state, id).loc;
    expect(loc).toMatchObject({ kind: "flying", x: 1.5 + 8 / 60, y: 2.5, travelled: 8 / 60 });
  });

  it("LEVEL_WATER: crosses the water and lands on board 3 after 19 calls", () => {
    const state = setup(LEVEL_WATER);
    const id = throwPork(state, 3.5, 3.5, 0);
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(19);
    expect(events).toEqual([{ e: "place", slot: 0, itemId: id }]);
    expect(getItem(state, id).loc).toEqual({ kind: "onStation", stationId: 3 });
    expect(stationItem(state, 3)?.id).toBe(id);
  });

  it("LEVEL_WATER: the pot on stove 2 rejects raw pork, so it lands on (6, 1)", () => {
    const state = setup(LEVEL_WATER);
    const pot = stationItem(state, 2);
    expect(pot?.def).toBe("pot");
    const id = throwPork(state, 2.5, 1.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 1 });
    expect(pot?.contents).toEqual([]);
  });

  it("LEVEL_KITCHEN: with nobody in the way it lands on (6, 2) once travelled reaches 5", () => {
    const state = setup();
    const id = throwPork(state, 1.5, 2.5, 0);
    let last = 0;
    for (let calls = 1; calls <= 100; calls++) {
      step(state);
      const loc = getItem(state, id).loc;
      if (loc.kind !== "flying") break;
      expect(loc.travelled).toBeLessThan(5);
      last = loc.travelled;
    }
    expect(last).toBeGreaterThan(5 - 8 / 60);
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 2 });
  });

  it("LEVEL_OPEN: hits the wall and lands on (5, 1)", () => {
    const state = setup(LEVEL_OPEN);
    const id = throwPork(state, 4.5, 1.5, 0);
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(12); // 1.5 tiles to x = 6, the wall: ceil(1.5 / (8/60)) = 12
    expect(events).toEqual([]);
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 5, ty: 1 });
  });

  it("LEVEL_WALKERS: a gate stops it exactly like a wall", () => {
    const state = setup(LEVEL_WALKERS);
    const id = throwPork(state, 4.5, 2.5, 0);
    const { calls } = flyOut(state, id);
    expect(calls).toBe(12); // as above: the gate is at x = 6
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 5, ty: 2 });
  });

  it("ends over water at range: the pork is destroyed and nothing respawns", () => {
    const state = setup(LEVEL_WATER_RUN);
    const id = throwPork(state, 1.5, 1.5, 0);
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(38); // ceil(5 / (8/60))
    expect(events).toEqual([]);
    expect(state.items.has(id)).toBe(false);
    expect(state.snapshot.removedItems).toContain(id);
    expect(state.pendingRespawns).toEqual([]);
  });

  it("puts raw rice into the pot on stove 12 and restarts its burnTicks", () => {
    const state = setup();
    getItem(state, POT).burnTicks = 100;
    placeChef(state, 0, 6.5, 3.5, 0);
    const rice = give(state, 0, ingredientInit("rice"), { lastHandler: null });
    throwFor(state);
    const { events } = flyOut(state, rice.id);
    expect(events).toEqual([{ e: "place", slot: 0, itemId: rice.id }]);
    expect(getItem(state, rice.id).loc).toEqual({ kind: "inContainer", containerId: POT });
    expect(getItem(state, POT).contents).toEqual([rice.id]);
    expect(getItem(state, POT).burnTicks).toBe(0);
    expect(getItem(state, rice.id).lastHandler).toBe(0);
  });

  it("lands on the floor before a counter that holds a plate (never onto the plate)", () => {
    const state = setup();
    const p = plate(state, { stationId: 10 }); // counter 10 at (4,3)
    const id = throwPork(state, 2.5, 3.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 3, ty: 3 });
    expect(p.contents).toEqual([]);
  });

  it("lands on an empty counter in its path", () => {
    const state = setup();
    const id = throwPork(state, 2.5, 3.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([{ e: "place", slot: 0, itemId: id }]);
    expect(getItem(state, id).loc).toEqual({ kind: "onStation", stationId: 10 });
  });

  it("steps several flying items in id order in one call", () => {
    const state = setup();
    const a = throwPork(state, 1.5, 2.5, 0, 0);
    const b = throwPork(state, 1.5, 6.5, 0, 1);
    step(state);
    expect(getItem(state, a).loc).toMatchObject({ travelled: 8 / 60 });
    expect(getItem(state, b).loc).toMatchObject({ travelled: 8 / 60 });
  });
});

// ---- landing fallbacks -----------------------------------------------------------------------

describe("stepFlights: landing", () => {
  it("prefers a free lastFreeTile to a free tile next to the current one", () => {
    // LEVEL_OPEN row 3 `#..C..#`: counter 1 at (3, 3) holds an egg, so it cannot receive. A BFS from
    // (3, 3) would find (4, 3) first; the item lands behind the counter on lastFreeTile (2, 3).
    const state = setup(LEVEL_OPEN);
    putOn(state, 1, ingredientInit("egg"));
    const id = throwPork(state, 1.5, 3.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 2, ty: 3 });
  });

  it("when lastFreeTile was taken meanwhile, searches from the current tile first (G8)", () => {
    const state = setup(LEVEL_OPEN);
    const id = throwPork(state, 4.5, 1.5, 0);
    for (let i = 0; i < 11; i++) step(state); // x ≈ 5.97, still over (5, 1)
    expect(getItem(state, id).loc).toMatchObject({ kind: "flying", lastFreeTile: { x: 5, y: 1 } });
    createItem(state, { ...ingredientInit("egg"), loc: { kind: "onFloor", tx: 5, ty: 1 } });
    expect(step(state)).toEqual([]); // the wall (6, 1)
    // BFS from (6, 1): its only walkable neighbour is (5, 1), now taken; from there +x is the wall
    // and +y (5, 2) is free.
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 5, ty: 2 });
  });

  it("when nothing is free around the current tile, searches from lastFreeTile (G8)", () => {
    // Row 1: thrown from (2, 1) over water into the wall (5, 1), whose neighbours are all water or wall.
    const level = withLevel(LEVEL_OPEN, {
      id: "fx-throw-island",
      grid: ["#########", "#1.~~#~~#", "#2.~~~~~#", "#3.~~~~~#", "#4.~~~~~#", "#########"],
    });
    const state = setup(level);
    const id = throwPork(state, 2.5, 1.5, 0);
    expect(getItem(state, id).loc).toMatchObject({ lastFreeTile: { x: 2, y: 1 } });
    for (let i = 0; i < 4; i++) step(state); // x ≈ 3.03, over the water
    createItem(state, { ...ingredientInit("egg"), loc: { kind: "onFloor", tx: 2, ty: 1 } });
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    // BFS from (2, 1): +x (3, 1) is water, +y (2, 2) is free.
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 2, ty: 2 });
  });

  it("with lastFreeTile null and no free tile from the current one, it is lost to the water", () => {
    // Row 1 `#1C##`: the chef's own tile holds an egg (so lastFreeTile starts null) and the counter
    // holds an egg (so it cannot receive); no other tile is reachable.
    const level = withLevel(LEVEL_OPEN, {
      id: "fx-throw-pocket",
      grid: ["#####", "#1C##", "#####", "#2#3#", "#4###", "#####"],
    });
    const state = setup(level);
    putOn(state, 1, ingredientInit("egg"));
    createItem(state, { ...ingredientInit("egg"), loc: { kind: "onFloor", tx: 1, ty: 1 } });
    const id = throwPork(state, 1.5, 1.5, 0);
    expect(getItem(state, id).loc).toMatchObject({ lastFreeTile: null });
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(4); // x = 1.5 + 4 × 8/60 reaches the counter (2, 1)
    expect(events).toEqual([]);
    expect(state.items.has(id)).toBe(false);
    expect(state.pendingRespawns).toEqual([]);
  });
});

// ---- catching --------------------------------------------------------------------------------

describe("stepFlights: catching", () => {
  it("slot 1 facing the item with empty hands catches it", () => {
    const state = setup();
    placeChef(state, 1, 4.5, 2.5, 128);
    const id = throwPork(state, 1.5, 2.5, 0);
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(19); // first within 0.5 of x = 4.5 at x = 1.5 + 19 × 8/60
    expect(events).toEqual([{ e: "catch", slot: 1, itemId: id }]);
    expect(heldItem(state, 1)?.id).toBe(id);
    expect(getItem(state, id).loc).toEqual({ kind: "held", slot: 1 });
    expect(getItem(state, id).lastHandler).toBe(1);
  });

  it("slot 1 facing across the path does not catch, and the item lands farther on", () => {
    const state = setup();
    placeChef(state, 1, 4.5, 2.5, 64); // facing +y: the item is always 90° off its facing
    const id = throwPork(state, 1.5, 2.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    expect(heldItem(state, 1)).toBeNull();
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 2 });
  });

  it("slot 1 facing 0 (away) does not catch, and the item lands farther on", () => {
    // Ruling (fix round 1): a chef catches only an item still approaching it. Once the item has passed
    // slot 1's centre it is in front of the chef, but moving away, so it is not caught.
    const state = setup();
    placeChef(state, 1, 4.5, 2.5, 0);
    const id = throwPork(state, 1.5, 2.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    expect(heldItem(state, 1)).toBeNull();
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 2 });
  });

  it("slot 1 holding a plate does not catch, and the item lands farther on", () => {
    const state = setup();
    placeChef(state, 1, 4.5, 2.5, 128);
    const p = plate(state, { slot: 1 });
    const id = throwPork(state, 1.5, 2.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    expect(heldItem(state, 1)?.id).toBe(p.id);
    expect(p.contents).toEqual([]);
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 2 });
  });

  it("a disconnected chef does not catch", () => {
    const state = setup();
    placeChef(state, 1, 4.5, 2.5, 128);
    setPlayerConnected(state, 1, false);
    const id = throwPork(state, 1.5, 2.5, 0);
    flyOut(state, id);
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 2 });
  });

  it("a chef who left the match (not present) does not catch", () => {
    const state = setup();
    placeChef(state, 1, 4.5, 2.5, 128);
    removePlayer(state, 1);
    const p1 = getPlayer(state, 1);
    if (p1 === null) throw new Error("no slot 1");
    p1.connected = true; // so that only `present` stops the catch
    const id = throwPork(state, 1.5, 2.5, 0);
    flyOut(state, id);
    expect(heldItem(state, 1)).toBeNull();
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 2 });
  });

  it("the thrower never catches its own item", () => {
    const state = setup();
    const id = throwPork(state, 1.5, 2.5, 0);
    expect(step(state)).toEqual([]); // 0.133 from the thrower's centre, straight ahead of it
    const { events } = flyOut(state, id);
    expect(events).toEqual([]);
    expect(heldItem(state, 0)).toBeNull();
    expect(getItem(state, id).loc).toEqual({ kind: "onFloor", tx: 6, ty: 2 });
  });

  it("two chefs reached at the same point of the step: the lower slot catches", () => {
    const state = newMatch({ slots: [0, 1, 2] });
    placeChef(state, 2, 4.5, 2.4, 128);
    placeChef(state, 1, 4.5, 2.6, 128);
    const id = throwPork(state, 1.5, 2.5, 0);
    const { events } = flyOut(state, id);
    expect(events).toEqual([{ e: "catch", slot: 1, itemId: id }]);
  });
});

// ---- catching along the segment covered in the tick ------------------------------------------

describe("stepFlights: the catch is tested along the whole step", () => {
  const STEP = 8 / 60;
  /** 16 thrower x positions spread across one tick of travel from x = 1.5. */
  const PHASES = Array.from({ length: 16 }, (_, k) => 1.5 + (k / 16) * STEP);

  /** Throws from (x, 2.5) facing +x with slot 1 at (cx, cy) facing `facing`; the events of the whole flight. */
  function flight(x: number, cx: number, cy: number, facing: number): GameEvent[] {
    const state = setup();
    placeChef(state, 1, cx, cy, facing);
    const id = throwPork(state, x, 2.5, 0);
    return flyOut(state, id).events;
  }

  it("the playtest case: 0.37 to the side, facing the thrower, catches at every tick phase", () => {
    // Floating Restaurant: thrower (7.14, 3.13) facing right, catcher (9.87, 3.50) facing left. The
    // end-of-tick window (within 0.5, inside the 60° cone, still approaching) is only 0.123 long.
    for (const x of PHASES) {
      expect(flight(x, 1.5 + 2.73, 2.5 + 0.37, 128), `thrower x ${x}`).toEqual([
        { e: "catch", slot: 1, itemId: 5 },
      ]);
    }
  });

  it.each([0, 0.1, 0.2, 0.3, 0.4, 0.45, 0.49, 0.499])(
    "lateral offset %s, facing the path, catches at every tick phase",
    (offset) => {
      for (const x of PHASES) {
        // Facing 160 = up-left: every approaching point within the radius is inside the cone.
        expect(flight(x, 4.5, 2.5 + offset, 160), `thrower x ${x}`).toEqual([
          { e: "catch", slot: 1, itemId: 5 },
        ]);
      }
    },
  );

  it("just outside catchRadius never catches", () => {
    for (const x of PHASES) expect(flight(x, 4.5, 2.5 + 0.5001, 160)).toEqual([]);
  });

  it("a catcher facing away never catches", () => {
    for (const x of PHASES) expect(flight(x, 4.5, 2.7, 0)).toEqual([]);
  });

  it("the item leaves the cone before it comes within catchRadius: never caught", () => {
    // Facing 112 (157.5°, left and a little down) from 0.35 below the path: the item is inside the
    // 60° cone only while at least 0.456 before the chef along x, but within 0.5 only from 0.357.
    for (const x of PHASES) expect(flight(x, 4.5, 2.85, 112)).toEqual([]);
  });

  it("mirror image: the item leaves the cone on the other edge before catchRadius: never caught", () => {
    // Facing 144 (202.5°, left and a little up) from 0.35 above the path: the item is inside the cone
    // only while at least 0.35 / tan 37.5° = 0.456 before the chef, within 0.5 only from 0.357.
    for (const x of PHASES) expect(flight(x, 4.5, 2.15, 144)).toEqual([]);
  });

  it.each([
    ["below the path, facing up-left", 2.8, 160],
    ["above the path, facing down-left", 2.2, 96],
    ["below the path, facing the thrower", 2.8, 128],
    ["above the path, facing the thrower", 2.2, 128],
  ])(
    "a catcher on either side of the flight line, %s, catches at every phase",
    (_n, cy, facing) => {
      for (const x of PHASES) {
        expect(flight(x, 4.5, cy, facing), `thrower x ${x}`).toEqual([
          { e: "catch", slot: 1, itemId: 5 },
        ]);
      }
    },
  );

  it("the half-angle is below 90°, as the schema requires (the cone is two half-planes)", () => {
    expect(tuning().targetHalfAngleDeg).toBeGreaterThan(0);
    expect(tuning().targetHalfAngleDeg).toBeLessThan(90);
  });

  it("a zero-length last step is a point test at the item's position", () => {
    const state = setup();
    placeChef(state, 1, 6.8, 2.5, 128); // the item ends at x = 6.5, 0.3 before slot 1
    const id = throwPork(state, 1.5, 2.5, 0);
    const item = getItem(state, id);
    const loc = item.loc;
    if (loc.kind !== "flying") throw new Error("not flying");
    for (const travelled of [5, 4.999999999999999]) {
      item.loc = { ...loc, x: 6.5, travelled }; // a last step of 0 or ~1e-15
      const events = step(state);
      expect(events, `travelled ${travelled}`).toEqual([{ e: "catch", slot: 1, itemId: id }]);
      moveItem(state, id, loc); // back into the air for the next case
    }
  });

  it("a zero-length step catches nothing outside the radius or behind the chef", () => {
    // 0.51 ahead facing the item (outside the radius); 0.1 behind facing the item (moving away);
    // 0.3 ahead facing away (outside the cone).
    for (const [cx, facing, travelled] of [
      [7.01, 128, 5],
      [6.4, 0, 5],
      [6.8, 0, 5],
      [7.01, 128, 4.999999999999999],
      [6.4, 0, 4.999999999999999],
      [6.8, 0, 4.999999999999999],
    ] as const) {
      const state = setup();
      placeChef(state, 1, cx, 2.5, facing);
      const id = throwPork(state, 1.5, 2.5, 0);
      const item = getItem(state, id);
      const loc = item.loc;
      if (loc.kind !== "flying") throw new Error("not flying");
      item.loc = { ...loc, x: 6.5, travelled };
      expect(step(state), `catcher x ${cx}, travelled ${travelled}`).toEqual([]);
    }
  });

  it("a catcher the item has already passed never catches, even facing it", () => {
    for (const x of PHASES) expect(flight(x, x - 0.3, 2.6, 0)).toEqual([]);
  });

  it("two catchers in one step: the one the item reaches first catches, whatever the slots", () => {
    // From x = 1.59 call 19 covers x 3.99 → 4.12: slot 2 at 4.5 is reached at x = 4.0, slot 1 at 4.6
    // only at x = 4.1. At the end point both qualify, but slot 2 qualified earlier in the step.
    const state = newMatch({ slots: [0, 1, 2] });
    placeChef(state, 1, 4.6, 2.5, 128);
    placeChef(state, 2, 4.5, 2.5, 128);
    const id = throwPork(state, 1.59, 2.5, 0);
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(19);
    expect(events).toEqual([{ e: "catch", slot: 2, itemId: id }]);
  });
});

// ---- outcome order when two apply in one tick -----------------------------------------------

describe("stepFlights: outcome order", () => {
  it("a catch wins over a counter that would receive the item", () => {
    // Counter 10 at (4, 3) is empty. Call 12 puts the item at x = 4.1, over the counter and 0.4 from
    // slot 1, who stands there facing the thrower.
    const state = setup();
    placeChef(state, 1, 4.5, 3.5, 128);
    const id = throwPork(state, 2.5, 3.5, 0);
    expect(canReceiveThrown(state, 10, id)).toBe(true);
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(12);
    expect(events).toEqual([{ e: "catch", slot: 1, itemId: id }]);
    expect(stationItem(state, 10)).toBeNull();
  });

  it("a station on the tile wins over reaching the range", () => {
    // LEVEL_WATER row 3: from x = 1.05 the 38th call reaches travelled = 5 exactly as the item enters
    // board 3 at (6, 3), which can chop raw pork.
    const state = setup(LEVEL_WATER);
    const id = throwPork(state, 1.05, 3.5, 0);
    const { calls, events } = flyOut(state, id);
    expect(calls).toBe(38);
    expect(events).toEqual([{ e: "place", slot: 0, itemId: id }]);
    expect(getItem(state, id).loc).toEqual({ kind: "onStation", stationId: 3 });
  });
});

// ---- canReceiveThrown ------------------------------------------------------------------------

describe("canReceiveThrown", () => {
  function held(state: MatchState, def: string, st?: "raw" | "chopped"): number {
    return give(state, 0, ingredientInit(def, st)).id;
  }

  it("an empty counter or crate top: true; a burning counter: false", () => {
    const state = setup();
    const pork = held(state, "pork");
    expect(canReceiveThrown(state, 10, pork)).toBe(true);
    expect(canReceiveThrown(state, 1, pork)).toBe(true); // rice crate, empty top
    station(state, 10).fire = { spreadTicks: 0, sprayTicks: 0 };
    expect(canReceiveThrown(state, 10, pork)).toBe(false);
  });

  it("a counter holding a plate: false (O-19)", () => {
    const state = setup();
    plate(state, { stationId: 10 });
    expect(canReceiveThrown(state, 10, held(state, "pork"))).toBe(false);
  });

  it("an empty board: only an ingredient it can chop", () => {
    const state = setup();
    expect(canReceiveThrown(state, 9, held(state, "carrot", "chopped"))).toBe(false);
    const raw = setup();
    expect(canReceiveThrown(raw, 9, held(raw, "carrot"))).toBe(true);
  });

  it("an empty grill: raw bread true, raw rice false", () => {
    const state = setup();
    expect(canReceiveThrown(state, 17, held(state, "bread"))).toBe(true);
    const other = setup();
    expect(canReceiveThrown(other, 17, held(other, "rice"))).toBe(false);
  });

  it("cookware on a station: true when cookwareRejects is null; an empty stove: false", () => {
    const state = setup();
    expect(canReceiveThrown(state, 12, held(state, "rice"))).toBe(true); // pot
    const other = setup();
    expect(canReceiveThrown(other, 12, held(other, "pork"))).toBe(false);
    const empty = setup();
    expect(canReceiveThrown(empty, 26, held(empty, "rice"))).toBe(false); // stove S, no cookware
  });

  it("other stations (serving window, trash, plate stack): false", () => {
    const state = setup();
    const pork = held(state, "pork");
    for (const id of [6, 7, 22]) expect(canReceiveThrown(state, id, pork)).toBe(false);
  });
});
