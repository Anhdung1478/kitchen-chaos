import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import type { Item } from "../items";
import type { MatchState, Slot } from "../match";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { give, ingredientInit, putIn } from "../testing/items";
import { newMatch } from "../testing/match";
import { tryServe } from "./serve";
import type { Order } from "./types";

useFixtureContent();

const T0 = 1000;
const PLATE_STACK = 7;
const BOWL_STACK = 8;

function order(id: number, recipeId: string, spawnTick: number, durationTicks: number): Order {
  return { id, recipeId, spawnTick, durationTicks, expiresAtTick: spawnTick + durationTicks };
}

function plateWith(state: MatchState, slot: Slot, recipe: "fried-rice" | "banh-mi"): Item {
  const plate = give(state, slot, { kind: "container", def: "plate", home: PLATE_STACK });
  const parts =
    recipe === "fried-rice"
      ? [
          ["rice", "cooked", "boil"],
          ["egg", "cooked", "fry"],
          ["carrot", "chopped", null],
          ["onion", "chopped", null],
        ]
      : [
          ["bread", "cooked", "grill"],
          ["pork", "cooked", "grill"],
          ["cucumber", "chopped", null],
          ["carrot", "chopped", null],
        ];
  for (const [def, st, method] of parts) {
    const part = putIn(state, plate.id, ingredientInit(def as string, st as "cooked" | "chopped"));
    part.method = method as "boil" | "fry" | "grill" | null;
  }
  return plate;
}

function setup(orders: Order[]): MatchState {
  const state = newMatch();
  state.orders = orders;
  state.nextOrderId = orders.length + 1;
  state.tick = T0 + 10;
  return state;
}

describe("tryServe", () => {
  it("scores a matching plate, destroys it and schedules the dirty return", () => {
    const state = setup([order(1, "fried-rice", T0, 4800)]);
    const plate = plateWith(state, 0, "fried-rice");
    const ids = [plate.id, ...plate.contents];
    const events: GameEvent[] = [];
    expect(tryServe(state, 0, plate.id, events)).toBe(true);
    expect(events).toEqual([
      { e: "orderServed", id: 1, slot: 0, base: 20, tip: 12, combo: 1, total: 32 },
    ]);
    expect(state.scoring.score).toBe(32);
    expect(state.scoring.combo).toBe(2);
    expect(state.orders).toEqual([]);
    expect(state.snapshot.removedItems).toEqual(ids);
    expect(state.items.has(plate.id)).toBe(false);
    expect(state.pendingReturns).toEqual([{ kind: "plate", atTick: T0 + 10 + 420 }]);
    expect(state.players[0]?.stats.ordersDelivered).toBe(1);
    expect(state.players[0]?.heldItemId).toBeNull();
  });

  it("fills the oldest of two matching orders", () => {
    const state = setup([order(1, "fried-rice", T0, 4800), order(2, "fried-rice", T0 + 5, 4800)]);
    const plate = plateWith(state, 0, "fried-rice");
    tryServe(state, 0, plate.id, []);
    expect(state.orders.map((o) => o.id)).toEqual([2]);
  });

  it("a match that is not the oldest order gets multiplier 1 and resets the combo", () => {
    const state = setup([order(1, "banh-mi", T0, 4800), order(2, "fried-rice", T0 + 5, 4800)]);
    state.scoring.combo = 3;
    const plate = plateWith(state, 1, "fried-rice");
    const events: GameEvent[] = [];
    expect(tryServe(state, 1, plate.id, events)).toBe(true);
    expect(events).toEqual([
      { e: "orderServed", id: 2, slot: 1, base: 20, tip: 12, combo: 1, total: 32 },
    ]);
    expect(state.scoring.combo).toBe(1);
    expect(state.orders.map((o) => o.id)).toEqual([1]);
  });

  it("applies the combo multiplier to the tip for an in-order serve", () => {
    const state = setup([order(1, "fried-rice", T0, 4800)]);
    state.scoring.combo = 3;
    const plate = plateWith(state, 0, "fried-rice");
    const events: GameEvent[] = [];
    tryServe(state, 0, plate.id, events);
    expect(events).toEqual([
      { e: "orderServed", id: 1, slot: 0, base: 20, tip: 12, combo: 3, total: 56 },
    ]);
  });

  it("rejects a wrong dish and changes nothing", () => {
    const state = setup([order(1, "fried-rice", T0, 4800)]);
    const plate = plateWith(state, 0, "banh-mi");
    const before = stateDigest(state);
    const events: GameEvent[] = [];
    expect(tryServe(state, 0, plate.id, events)).toBe(false);
    expect(events).toEqual([{ e: "dishRejected", slot: 0 }]);
    expect(stateDigest(state)).toBe(before);
  });

  it("rejects an empty bowl and a plate with an extra ingredient", () => {
    const state = setup([order(1, "fried-rice", T0, 4800)]);
    const bowl = give(state, 1, { kind: "container", def: "bowl", home: BOWL_STACK });
    expect(tryServe(state, 1, bowl.id, [])).toBe(false);
    const plate = plateWith(state, 0, "fried-rice");
    putIn(state, plate.id, ingredientInit("rice", "raw"));
    const events: GameEvent[] = [];
    expect(tryServe(state, 0, plate.id, events)).toBe(false);
    expect(events).toEqual([{ e: "dishRejected", slot: 0 }]);
  });

  it.each([
    // [ticksLeft, expected tip] with duration 3000: tiers at 2000 and 1000 ticks left
    [2001, 12],
    [2000, 8],
    [1001, 8],
    [1000, 4],
    [0, 4],
  ])("tip with %i ticks left is %i", (left, tip) => {
    const state = setup([order(1, "fried-rice", T0, 3000)]);
    state.tick = T0 + 3000 - left;
    const plate = plateWith(state, 0, "fried-rice");
    const events: GameEvent[] = [];
    tryServe(state, 0, plate.id, events);
    expect(events[0]).toMatchObject({ e: "orderServed", tip });
  });
});
