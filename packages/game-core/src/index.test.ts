import type { CookMethod, ItemState } from "@kc/game-content";
import type { CookingMethod, IngredientState } from "@kc/shared";
import { describe, expect, it } from "vitest";
import * as api from "./index";
import { createMatch, createRng, stepMovement, tickMatch } from "./index";
import type { Item } from "./items";

describe("@kc/game-core public index", () => {
  it("exports the simulation entry points as functions", () => {
    expect(typeof createRng).toBe("function");
    expect(typeof createMatch).toBe("function");
    expect(typeof tickMatch).toBe("function");
    expect(typeof stepMovement).toBe("function");
  });

  it("exports exactly the run-time names of contracts §3.14 finished so far", () => {
    expect(Object.keys(api).sort()).toEqual(
      [
        "createRng",
        "loadLevel",
        "stationAt",
        "isWalkableTile",
        "TICK_DT",
        "toMoveInput",
        "stepMovement",
        "resolveTileCollision",
        "resolveChefPushes",
        "quantizeFacing",
        "facingVector",
        "setTileSolid",
        "createCollisionWorld",
        "bodyFromSnap",
        "selectProfile",
        "checkInvariants",
        "componentOf",
        "componentMatches",
        "isValidPartial",
        "isExactDish",
        "matchOrder",
        "findTarget",
        "findFireTarget",
        "findDropTile",
        "selectInteractRule",
        "selectPrepKind",
        "promptFor",
        "finishedDishOf",
        "tipFor",
        "starsFor",
        "createMatch",
        "queueInput",
        "tickMatch",
        "setPlayerConnected",
        "removePlayer",
        "getPlayer",
        "buildResult",
        "buildSnapshot",
        "commitSnapshot",
      ].sort(),
    );
    for (const value of Object.values(api)) expect(value).toBeDefined();
    expect(api.TICK_DT).toBe(1 / 60);
  });
});

// ---- compile-time: the simulation's item state and cook method are the wire's ----------------
// contracts §1.1: shared's IngredientState and CookingMethod are "the same strings as content's
// ItemState / CookMethod", which the simulation's Item uses. If either side drifts, typecheck fails.

type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Check<T extends true> = T;
export type SharedTypeChecks = [
  Check<Mutual<ItemState, IngredientState>>,
  Check<Mutual<CookMethod, CookingMethod>>,
  Check<Mutual<NonNullable<Item["state"]>, IngredientState>>,
  Check<Mutual<NonNullable<Item["method"]>, CookingMethod>>,
];
// The check is not vacuous: a one-sided match fails it.
// @ts-expect-error "raw" is assignable to IngredientState but not the other way round
export type NotMutual = Check<Mutual<"raw", IngredientState>>;
