import type { CookMethod, ItemState } from "@kc/game-content";
import type { CookingMethod, IngredientState } from "@kc/shared";
import { describe, expect, it } from "vitest";
import * as api from "./index";
import { createMatch, createRng, stepMovement, tickMatch } from "./index";
import type {
  CarAt,
  ChefBody,
  CollisionWorld,
  Component,
  DirtyCounts,
  Dish,
  EnvMechanic,
  EnvRuntime,
  FireState,
  FlightEnd,
  InitialEquipment,
  InputQueueState,
  InteractRule,
  InteractView,
  Item,
  ItemLocation,
  ItemView,
  LevelRuntime,
  MatchPhase,
  MatchPlayerInit,
  MatchState,
  MoveInput,
  Order,
  PlankAt,
  PlayerState,
  PrepKind,
  Prompt,
  RejectReason,
  Rng,
  ScoreState,
  Slot,
  SnapViewInput,
  StationInstance,
  StationView,
  Target,
  TargetCandidates,
  ThrowAimInput,
  TilePos,
  WalkerAt,
} from "./index";

// The full §3.14 run-time list: 49 names. Most are exported since the environment line (Milestone 5);
// predictEnvStep and settleChefsOffTiles were added for the client's gangplank prediction,
// predictAfterMove, walkersAt, carsAt, carWarnings and planksAt for Milestone 12.
const ALL = [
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
  "selectInteractRule",
  "SECOND_PRESS_TICKS",
  "selectPrepKind",
  "promptFor",
  "finishedDishOf",
  "throwAimFor",
  "tipFor",
  "starsFor",
  "applyEnvSnaps",
  "predictEnvStep",
  "predictAfterMove",
  "settleChefsOffTiles",
  "walkersAt",
  "carsAt",
  "carWarnings",
  "planksAt",
  "ENV_MECHANICS",
  "createMatch",
  "queueInput",
  "tickMatch",
  "setPlayerConnected",
  "removePlayer",
  "buildResult",
  "getPlayer",
  "buildSnapshot",
  "commitSnapshot",
];

describe("@kc/game-core public index", () => {
  it("exports the simulation entry points as functions", () => {
    expect(typeof createRng).toBe("function");
    expect(typeof createMatch).toBe("function");
    expect(typeof tickMatch).toBe("function");
    expect(typeof stepMovement).toBe("function");
  });

  it("exports exactly the run-time names of contracts §3.14", () => {
    expect(ALL).toHaveLength(49);
    expect(Object.keys(api).sort()).toEqual([...ALL].sort());
    for (const value of Object.values(api)) expect(value).toBeDefined();
    expect(api.TICK_DT).toBe(1 / 60);
    expect(api.SECOND_PRESS_TICKS).toBe(30);
  });

  it("exports what the web client needs as functions", () => {
    for (const name of [
      "loadLevel",
      "stationAt",
      "isWalkableTile",
      "toMoveInput",
      "stepMovement",
      "bodyFromSnap",
      "createCollisionWorld",
      "setTileSolid",
      "selectProfile",
      "facingVector",
      "promptFor",
      "findTarget",
      "selectInteractRule",
      "selectPrepKind",
      "isExactDish",
      "componentOf",
      "finishedDishOf",
      "applyEnvSnaps",
      "predictEnvStep",
      "predictAfterMove",
      "walkersAt",
      "carsAt",
      "carWarnings",
      "planksAt",
    ] as const) {
      expect(typeof api[name]).toBe("function");
    }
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
// ---- compile-time: every type name of contracts §3.14 is exported from the index -------------
export type PublicTypes = [
  Rng,
  LevelRuntime,
  StationInstance,
  FireState,
  TilePos,
  InitialEquipment,
  ChefBody,
  MoveInput,
  CollisionWorld,
  Item,
  ItemLocation,
  DirtyCounts,
  Component,
  Dish,
  Target,
  TargetCandidates,
  ItemView,
  StationView,
  InteractView,
  InteractRule,
  RejectReason,
  PrepKind,
  SnapViewInput,
  Prompt,
  ThrowAimInput,
  FlightEnd,
  Order,
  ScoreState,
  EnvMechanic,
  EnvRuntime,
  WalkerAt,
  CarAt,
  PlankAt,
  MatchState,
  MatchPhase,
  MatchPlayerInit,
  PlayerState,
  Slot,
  InputQueueState,
];

// The check is not vacuous: a one-sided match fails it.
// @ts-expect-error "raw" is assignable to IngredientState but not the other way round
export type NotMutual = Check<Mutual<"raw", IngredientState>>;
