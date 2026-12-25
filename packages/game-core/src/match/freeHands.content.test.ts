// A chef can always free the hands (docs/game-design.md §4), on every stage: with something on every counter,
// board, grill and crate, cookware on every stove, and a dish with food on the last place of every stack.
import { CHAPTERS, getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { resolveInteract, SECOND_PRESS_TICKS } from "../interaction";
import { checkInvariants, heldItem, stationItem, type Item } from "../items";
import { isWalkableTile, stackKind, type StationInstance } from "../level";
import { give, ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import type { MatchState } from "./types";

const FOOD = "beef";
/** A tile beside the station: where the chef stands, and the way it faces from there. */
const SIDES = [
  { dx: 0, dy: 1, facing: 192 },
  { dx: 0, dy: -1, facing: 64 },
  { dx: 1, dy: 0, facing: 128 },
  { dx: -1, dy: 0, facing: 0 },
] as const;

/** Something on every station that holds items, every stack with its last dish filled; the other dishes are dirty. */
function fullKitchen(id: string): MatchState {
  const state = newMatch({ level: getLevel(id), slots: [0] });
  const stations = state.level.stations;
  const sink = stations.find((s) => s.type === "sink");
  if (sink === undefined) throw new Error("no sink");
  for (const s of stations) {
    if (["counter", "crate", "board", "grill"].includes(s.type) && s.itemId === null) {
      putOn(state, s.id, ingredientInit(FOOD));
    }
    const kind = stackKind(s.type);
    if (kind === null) continue;
    if (kind === "plate") sink.dirtyPlates += s.clean - 1;
    else sink.dirtyBowls += s.clean - 1;
    s.clean = 0;
    putIn(state, putOn(state, s.id, { kind: "container", def: kind, home: s.id }).id, {
      ...ingredientInit(FOOD, "chopped"),
    });
  }
  return state;
}

/** E at the station, from beside it. */
function press(state: MatchState, s: StationInstance): void {
  const side = SIDES.find((d) => isWalkableTile(state.level, s.x + d.dx, s.y + d.dy));
  if (side === undefined) return;
  placeChef(state, 0, s.x + side.dx + 0.5, s.y + side.dy + 0.5, side.facing);
  state.tick += SECOND_PRESS_TICKS;
  resolveInteract(state, 0, []);
}

/** Tries every station until the hands are empty; a dish or a pot may be emptied on the way. */
function freeHands(state: MatchState): string {
  const used: string[] = [];
  for (let presses = 0; presses < 2; presses++) {
    for (const s of state.level.stations) {
      const held = heldItem(state, 0);
      const inside = held?.contents.length;
      press(state, s);
      const now = heldItem(state, 0);
      if (now === null) return [...used, s.type].join(" then ");
      if (now.id !== held?.id) throw new Error(`the hands got ${now.def} at the ${s.type}`);
      if (now.contents.length !== inside) {
        used.push(s.type);
        break;
      }
    }
  }
  throw new Error(
    `still holds ${heldItem(state, 0)?.def} after ${used.join(" then ") || "nothing"}`,
  );
}

/** Takes one of the dirty dishes out of the sink: it was washed, and a chef holds it. */
function washedDish(state: MatchState, def: "plate" | "bowl"): Item | null {
  const sink = state.level.stations.find((s) => s.type === "sink");
  const count = def === "plate" ? "dirtyPlates" : "dirtyBowls";
  const stack = state.level.stations.find((s) => stackKind(s.type) === def);
  if (sink === undefined || stack === undefined || sink[count] === 0) return null;
  sink[count] -= 1;
  return give(state, 0, { kind: "container", def, home: stack.id });
}

/** Lifts what stands on the station into the hands. */
function lift(state: MatchState, type: StationInstance["type"], def: string): Item {
  const s = state.level.stations.find(
    (x) => x.type === type && stationItem(state, x.id)?.def === def,
  );
  if (s === undefined) throw new Error(`no ${def} on a ${type}`);
  press(state, s);
  const held = heldItem(state, 0);
  if (held?.def !== def) throw new Error(`could not lift the ${def}`);
  return held;
}

/** What the model of the dish rack can show: the capacity in game-renderer/src/stations/dish-rack.ts. */
const RACK_SHOWS = { plate: 10, bowl: 8 } as const;

describe.each(CHAPTERS.flatMap((c) => c.stages))("in a full kitchen of %s", (id) => {
  it("all dishes together fit the dish rack", () => {
    for (const p of Object.values(getLevel(id).profiles)) {
      expect(p.plateCount).toBeLessThanOrEqual(RACK_SHOWS.plate);
      expect(p.bowlCount).toBeLessThanOrEqual(RACK_SHOWS.bowl);
    }
  });

  it.each(["plate", "bowl"] as const)("a clean %s goes onto the dish rack", (def) => {
    const state = fullKitchen(id);
    expect(checkInvariants(state)).toEqual([]);
    if (washedDish(state, def) === null) {
      expect(state.level.def.profiles["1"][`${def}Count`]).toBe(0);
      return;
    }
    expect(freeHands(state)).toBe("dish-rack");
    expect(checkInvariants(state)).toEqual([]);
  });

  it("food, a dish with food, a dirty stack, cookware and the extinguisher find a place too", () => {
    const cases: ((state: MatchState) => void)[] = [
      (state) => void give(state, 0, ingredientInit(FOOD)),
      (state) => {
        const dish = washedDish(state, "plate") ?? washedDish(state, "bowl");
        if (dish === null) throw new Error("no dish");
        putIn(state, dish.id, ingredientInit(FOOD, "burnt"));
      },
      (state) => {
        const sink = state.level.stations.find((s) => s.type === "sink");
        if (sink === undefined) throw new Error("no sink");
        const dirty = { plates: sink.dirtyPlates, bowls: sink.dirtyBowls };
        sink.dirtyPlates = 0;
        sink.dirtyBowls = 0;
        give(state, 0, { kind: "dirty-stack", def: "dirty-stack", dirty });
      },
      (state) => {
        lift(state, "counter", "extinguisher");
        // Its counter is taken at once.
        const free = state.level.stations.find((s) => s.type === "counter" && s.itemId === null);
        if (free !== undefined) putOn(state, free.id, ingredientInit(FOOD));
      },
    ];
    for (const def of ["pot", "pan", "steamer"]) {
      if ([...fullKitchen(id).items.values()].some((i) => i.def === def)) {
        cases.push((state) => void lift(state, "stove", def));
      }
    }
    for (const [i, hold] of cases.entries()) {
      const state = fullKitchen(id);
      hold(state);
      expect(() => freeHands(state), `case ${i}`).not.toThrow();
      expect(heldItem(state, 0)).toBeNull();
      expect(checkInvariants(state), `case ${i}`).toEqual([]);
    }
  });
});
