import { describe, expect, it } from "vitest";
import {
  ChefDefSchema,
  ContainerDefSchema,
  CookwareDefSchema,
  DifficultyProfileSchema,
  EnvMechanicDefSchema,
  GangplankDefSchema,
  IngredientDefSchema,
  LevelDefSchema,
  MIN_GANGPLANK_PHASE_SECONDS,
  MapSymbolDefSchema,
  RecipeComponentSchema,
  RecipeDefSchema,
  StationTypeDefSchema,
  TransitionSchema,
  TuningSchema,
  parseEntry,
  parseList,
} from "./schema";
import type { z } from "zod";
import { DifficultyProfileSchema as SharedDifficultyProfileSchema } from "@kc/shared";

function messages(schema: z.ZodType, value: unknown): string {
  const r = schema.safeParse(value);
  if (r.success) return "";
  return r.error.issues.map((i) => i.message).join("\n");
}
function fails(schema: z.ZodType, value: unknown, text?: string): void {
  const r = schema.safeParse(value);
  expect(r.success).toBe(false);
  if (text !== undefined) expect(messages(schema, value)).toContain(text);
}

const pork = {
  id: "pork",
  nameKey: "ingredient.pork",
  transitions: [
    { via: "chop", from: "raw", to: "chopped", seconds: 2 },
    { via: "grill", from: "chopped", to: "cooked", seconds: 8 },
  ],
};

describe("IngredientDefSchema and TransitionSchema", () => {
  it("accepts a valid ingredient", () => {
    expect(IngredientDefSchema.safeParse(pork).success).toBe(true);
  });
  it("rejects a wrong nameKey, naming the expected one", () => {
    fails(IngredientDefSchema, { ...pork, nameKey: "ingredient.porc" }, "ingredient.pork");
  });
  it("rejects a duplicate (from, via) pair", () => {
    const dup = {
      ...pork,
      transitions: [
        { via: "boil", from: "raw", to: "cooked", seconds: 5 },
        { via: "boil", from: "raw", to: "cooked", seconds: 6 },
      ],
    };
    fails(IngredientDefSchema, dup, "duplicate transition raw/boil");
  });
  it("rejects unknown keys", () => {
    fails(IngredientDefSchema, { ...pork, foo: 1 }, "Unrecognized key");
  });
  it("checks cookedNameKey", () => {
    const ok = IngredientDefSchema.safeParse({ ...pork, cookedNameKey: "ingredient.pork.cooked" });
    expect(ok.success).toBe(true);
    fails(IngredientDefSchema, { ...pork, cookedNameKey: "x" });
  });
  it("rejects bad transitions", () => {
    fails(
      TransitionSchema,
      { via: "chop", from: "raw", to: "cooked", seconds: 1 },
      'to must be "chopped"',
    );
    fails(
      TransitionSchema,
      { via: "chop", from: "chopped", to: "chopped", seconds: 1 },
      "chop must start from raw",
    );
    fails(TransitionSchema, { via: "boil", from: "raw", to: "cooked", seconds: 0 });
  });
});

describe("equipment and stations", () => {
  it("rejects cookware with the wrong method", () => {
    fails(CookwareDefSchema, { id: "pot", nameKey: "cookware.pot", method: "fry", capacity: 4 });
    const ok = CookwareDefSchema.safeParse({
      id: "pot",
      nameKey: "cookware.pot",
      method: "boil",
      capacity: 4,
    });
    expect(ok.success).toBe(true);
  });
  it("rejects a container with the wrong stack", () => {
    fails(ContainerDefSchema, { id: "bowl", nameKey: "container.bowl", stack: "plate-stack" });
  });
  it("rejects a flammable station that holds nothing", () => {
    fails(StationTypeDefSchema, {
      type: "crate",
      nameKey: "station.crate",
      holdsItem: false,
      flammable: true,
    });
  });
});

describe("MapSymbolDefSchema", () => {
  it("rejects a crate station", () => {
    fails(MapSymbolDefSchema, { kind: "station", station: "crate" });
  });
  it("accepts valid symbols", () => {
    for (const v of [
      { kind: "station", station: "stove", cookware: "pot" },
      { kind: "spawn", spawnIndex: 3 },
      { kind: "tile", tile: "water" },
    ]) {
      expect(MapSymbolDefSchema.safeParse(v).success).toBe(true);
    }
  });
  it("rejects spawnIndex 4", () => {
    fails(MapSymbolDefSchema, { kind: "spawn", spawnIndex: 4 });
  });
});

describe("RecipeComponentSchema and RecipeDefSchema", () => {
  it("requires a method exactly on cooked components", () => {
    fails(
      RecipeComponentSchema,
      { ingredient: "rice", state: "cooked" },
      "cooked component needs a method",
    );
    fails(
      RecipeComponentSchema,
      { ingredient: "carrot", state: "chopped", method: "boil" },
      "method is only allowed on cooked components",
    );
    const ok = RecipeComponentSchema.safeParse({
      ingredient: "rice",
      state: "cooked",
      method: "boil",
    });
    expect(ok.success).toBe(true);
  });

  const recipe = {
    id: "pork-rice",
    nameKey: "recipe.pork-rice",
    icon: "dish:pork-rice",
    family: "rice",
    container: "plate",
    components: [
      { ingredient: "rice", state: "cooked", method: "boil" },
      { ingredient: "pork", state: "cooked", method: "grill" },
    ],
    baseScore: 20,
    deadlineSeconds: 90,
    difficulty: 2,
    stations: ["crate", "stove"],
    cookware: ["pot"],
  };
  it("accepts a valid recipe and rejects bad ones", () => {
    expect(RecipeDefSchema.safeParse(recipe).success).toBe(true);
    fails(RecipeDefSchema, { ...recipe, icon: "dish:other" });
    fails(RecipeDefSchema, { ...recipe, stations: ["crate", "crate"] }, "duplicate entry crate");
    fails(RecipeDefSchema, { ...recipe, difficulty: 4 });
    fails(RecipeDefSchema, { ...recipe, family: "soup" });
  });

  it("wants 2 to 4 components", () => {
    const part = { ingredient: "rice", state: "cooked", method: "boil" };
    const withCount = (n: number) => ({ ...recipe, components: Array<typeof part>(n).fill(part) });
    for (const n of [2, 3, 4]) expect(RecipeDefSchema.safeParse(withCount(n)).success).toBe(true);
    for (const n of [0, 1, 5]) fails(RecipeDefSchema, withCount(n));
  });
});

describe("ChefDefSchema", () => {
  const chef = {
    id: "tomato",
    nameKey: "chef.tomato",
    uniformColor: "#ff0000",
    hat: "tall",
    face: "round-eyes",
  };
  it("validates colours and hats", () => {
    expect(ChefDefSchema.safeParse(chef).success).toBe(true);
    fails(ChefDefSchema, { ...chef, uniformColor: "red" });
    fails(ChefDefSchema, { ...chef, uniformColor: "#FF0000" });
    fails(ChefDefSchema, { ...chef, hat: "crown" });
  });
});

const profile = {
  orderInterval: 20,
  maxActiveOrders: 3,
  recipeWeights: { a: 1, b: 2 },
  deadlineMultiplier: 1,
  starThresholds: [60, 120, 180],
  plateCount: 2,
  bowlCount: 0,
  extraStations: [],
};

describe("DifficultyProfileSchema", () => {
  it("accepts a valid profile and rejects bad ones", () => {
    expect(DifficultyProfileSchema.safeParse(profile).success).toBe(true);
    fails(
      DifficultyProfileSchema,
      { ...profile, starThresholds: [60, 60, 180] },
      "strictly ascending",
    );
    fails(DifficultyProfileSchema, { ...profile, starThresholds: [0, 10, 20] });
    fails(DifficultyProfileSchema, { ...profile, starThresholds: [60.5, 120, 180] });
    fails(DifficultyProfileSchema, { ...profile, maxActiveOrders: 0 });
    fails(DifficultyProfileSchema, { ...profile, plateCount: -1 });
  });
});

describe("content profiles against the wire schema", () => {
  const profiles = [
    profile,
    { ...profile, plateCount: 0, bowlCount: 3, starThresholds: [1, 2, 3] },
    {
      ...profile,
      maxActiveOrders: 5,
      extraStations: [
        { x: 0, y: 0, symbol: "S" },
        { x: 3, y: 2, symbol: "a" },
      ],
    },
  ];
  it.each(profiles.map((p, i) => [i, p] as const))("profile %i is accepted by both", (_i, p) => {
    expect(DifficultyProfileSchema.safeParse(p).success).toBe(true);
    expect(SharedDifficultyProfileSchema.safeParse(p).success).toBe(true);
  });
});

const level = {
  id: "test-kitchen",
  nameKey: "level.test-kitchen",
  theme: "test-kitchen",
  grid: ["#####", "#1.a#", "#####"],
  crates: { a: "rice" },
  menu: ["a", "b"],
  durationSeconds: 240,
  profiles: { "1": profile, "2": profile, "3": profile, "4": profile },
  environment: [],
  testOnly: true,
};
const gangplank = {
  id: "gangplank",
  extendedSeconds: 10,
  retractedSeconds: 8,
  startsExtended: true,
};

describe("LevelDefSchema", () => {
  it("accepts a valid level", () => {
    expect(LevelDefSchema.safeParse(level).success).toBe(true);
  });
  it("takes only a known theme", () => {
    expect(LevelDefSchema.safeParse({ ...level, theme: "night-market" }).success).toBe(true);
    for (const theme of ["busy-street", "sky-balloons", "volcano-rim"]) {
      expect(LevelDefSchema.safeParse({ ...level, theme }).success, theme).toBe(true);
    }
    expect(LevelDefSchema.safeParse({ ...level, theme: "attic" }).success).toBe(false);
  });
  it("rejects ragged grids", () => {
    fails(
      LevelDefSchema,
      { ...level, grid: ["#####", "#####", "####"] },
      "grid row 2 has length 4, expected 5",
    );
  });
  it("requires weight keys to equal the menu", () => {
    const bad = {
      ...level,
      profiles: { ...level.profiles, "3": { ...profile, recipeWeights: { a: 1, c: 1 } } },
    };
    fails(LevelDefSchema, bad, "profile 3: recipeWeights keys must equal menu");
  });
  it("requires a profile for every player count, and no other", () => {
    for (const n of ["1", "2", "3", "4"]) {
      const profiles = Object.fromEntries(
        Object.entries(level.profiles).filter(([key]) => key !== n),
      );
      expect(LevelDefSchema.safeParse({ ...level, profiles }).success, n).toBe(false);
    }
    const five = { ...level.profiles, "5": profile };
    expect(LevelDefSchema.safeParse({ ...level, profiles: five }).success).toBe(false);
  });
  it("checks the weights of the one-player profile like the others", () => {
    const bad = {
      ...level,
      profiles: { ...level.profiles, "1": { ...profile, recipeWeights: { a: 1 } } },
    };
    fails(LevelDefSchema, bad, "profile 1: recipeWeights keys must equal menu");
  });
  it("requires a positive weight", () => {
    const zero = { ...profile, recipeWeights: { a: 0, b: 0 } };
    fails(
      LevelDefSchema,
      { ...level, profiles: { ...level.profiles, "2": zero } },
      "profile 2: at least one recipe weight must be greater than 0",
    );
  });
  it("wants one dish rack beside every sink, and one sink beside every rack", () => {
    const problems = (...rows: string[]) => messages(LevelDefSchema, { ...level, grid: rows });
    expect(problems("#KR##", "#...#", "#####")).toBe("");
    expect(problems("#RK##", "#...#", "#####")).toBe("");
    expect(problems("#K###", "#R..#", "#####")).toBe("");
    expect(problems("#KR##", "#...#", "#RK##")).toBe("");
    expect(problems("#K.R#", "#...#", "#####")).toContain(
      "sink at (1,0) has 0 dish racks beside it, not 1 with 1 players",
    );
    // Not over the corner.
    expect(problems("#K..#", "#.R.#", "#####")).toContain(
      "dish rack at (2,1) has 0 sinks beside it, not 1 with 1 players",
    );
    expect(problems("#RKR#", "#...#", "#####")).toContain("sink at (2,0) has 2 dish racks");
    expect(problems("#KRK#", "#...#", "#####")).toContain("dish rack at (2,0) has 2 sinks");
  });
  it("wants the rack at every player count, with the stations that count adds", () => {
    const more = { ...profile, extraStations: [{ x: 2, y: 0, symbol: "K" }] };
    const profiles = { ...level.profiles, "4": more };
    const found = messages(LevelDefSchema, {
      ...level,
      grid: ["#C.##", "#...#", "#####"],
      profiles,
    });
    expect(found).toContain("sink at (2,0) has 0 dish racks beside it, not 1 with 4 players");
    expect(found).not.toContain("with 3 players");
  });
  it("rejects duplicate environment mechanics", () => {
    fails(LevelDefSchema, { ...level, environment: [gangplank, gangplank] });
    expect(LevelDefSchema.safeParse({ ...level, environment: [gangplank] }).success).toBe(true);
  });
  it("rejects non-lowercase crate keys", () => {
    fails(LevelDefSchema, { ...level, crates: { A: "rice" } });
  });
});

const tuning = {
  chefRadius: 0.35,
  walkSpeed: 4.2,
  acceleration: 40,
  dashSpeed: 11,
  dashSeconds: 0.15,
  dashCooldownSeconds: 0.6,
  chefPushFraction: 0.5,
  targetRange: 1.1,
  targetHalfAngleDeg: 60,
  dropReach: 0.75,
  extinguisherRange: 2,
  throwSpeed: 8,
  throwRange: 5,
  catchRadius: 0.5,
  burnWarnSeconds: 4,
  burnSeconds: 8,
  igniteSeconds: 6,
  fireSpreadSeconds: 10,
  extinguishSeconds: 1.5,
  dirtyReturnSeconds: 7,
  washSeconds: 2.5,
  equipmentRespawnSeconds: 3,
  countdownSeconds: 3,
  secondOrderDelaySeconds: 3,
  repeatRecipeWeightFactor: 0.35,
  disconnectDropSeconds: 3,
  walkerRadius: 0.3,
  walkerPushMax: 0.12,
  carSpeed: 7,
  carWarnSeconds: 2,
  carHitMargin: 0.2,
  knockoutSeconds: 2,
  plankTurnSeconds: 0.8,
  rumbleSeconds: 3,
  emberFallSeconds: 1.5,
  emberStaggerSeconds: 0.4,
  floorFireSeconds: 30,
  tipHigh: 12,
  tipMid: 8,
  tipLow: 4,
  maxCombo: 4,
  expiryPenalty: 10,
};

describe("TuningSchema", () => {
  it("accepts the contract values and rejects inconsistent ones", () => {
    expect(TuningSchema.safeParse(tuning).success).toBe(true);
    fails(TuningSchema, { ...tuning, burnWarnSeconds: 9 });
    fails(TuningSchema, { ...tuning, tipHigh: 4 });
    fails(TuningSchema, { ...tuning, maxCombo: 2.5 });
    fails(TuningSchema, { ...tuning, carSpeed: 0 });
    fails(TuningSchema, { ...tuning, floorFireSeconds: undefined });
  });
  it("targetHalfAngleDeg must be in (0, 90): the catch cone is two half-planes", () => {
    expect(TuningSchema.safeParse({ ...tuning, targetHalfAngleDeg: 89.9 }).success).toBe(true);
    fails(TuningSchema, { ...tuning, targetHalfAngleDeg: 90 });
    fails(TuningSchema, { ...tuning, targetHalfAngleDeg: 120 });
    fails(TuningSchema, { ...tuning, targetHalfAngleDeg: 0 });
  });
});

describe("parseEntry and parseList", () => {
  it("names the entry and the dotted path", () => {
    const bad = {
      ...pork,
      transitions: [pork.transitions[0], { ...pork.transitions[1], seconds: 0 }],
    };
    expect(() => parseEntry(IngredientDefSchema, bad, 'ingredient "pork"')).toThrow(
      /^Invalid ingredient "pork":\n {2}transitions\.1\.seconds: /,
    );
  });
  it("reports (root) for root issues", () => {
    expect(() => parseEntry(IngredientDefSchema, 5, "x")).toThrow("(root): ");
  });
  it("returns parsed values", () => {
    expect(parseEntry(IngredientDefSchema, pork, "x")).toEqual(pork);
  });
  it("names failing list entries by id or index", () => {
    expect(() => parseList(IngredientDefSchema, [{ ...pork, nameKey: "x" }], "ingredient")).toThrow(
      'Invalid ingredient "pork":',
    );
    expect(() => parseList(IngredientDefSchema, [pork, 7], "ingredient")).toThrow(/#1/);
  });
  it("rejects duplicate ids", () => {
    expect(() => parseList(IngredientDefSchema, [pork, pork], "ingredient")).toThrow(
      'Duplicate ingredient id "pork"',
    );
  });
  it("returns a new array of new objects", () => {
    const input = [pork];
    const out = parseList(IngredientDefSchema, input, "ingredient");
    expect(out).not.toBe(input);
    expect(out[0]).not.toBe(pork);
    expect(out).toEqual(input);
  });
});

describe("GangplankDefSchema", () => {
  const plank = { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true };

  it("accepts phases of at least one simulation tick", () => {
    expect(
      GangplankDefSchema.safeParse({
        ...plank,
        extendedSeconds: MIN_GANGPLANK_PHASE_SECONDS,
        retractedSeconds: MIN_GANGPLANK_PHASE_SECONDS,
      }).success,
    ).toBe(true);
  });

  it("rejects a phase shorter than one tick", () => {
    fails(GangplankDefSchema, { ...plank, extendedSeconds: 0.01 });
    fails(GangplankDefSchema, { ...plank, retractedSeconds: 0.01 });
  });
});

describe("EnvMechanicDefSchema", () => {
  const route = {
    path: [
      { x: 0, y: 4 },
      { x: 7, y: 4 },
      { x: 7, y: 8 },
    ],
    speed: 1.4,
    everySeconds: 7,
    offsetSeconds: 0,
    looks: ["shopper", "porter", "tourist"],
  };
  const lane = {
    axis: "x",
    at: 5,
    direction: -1,
    everySeconds: 12,
    offsetSeconds: 5,
    vehicle: "van",
  };
  const plank = { pivot: { x: 6, y: 3 }, length: 3, directions: ["E", "S"] };
  const eruption = { id: "eruption", firstSeconds: 15, everySeconds: 36, embers: [1, 2, 3, 10] };
  const walkers = (patch: object) => ({ id: "walkers", routes: [{ ...route, ...patch }] });
  const cars = (patch: object) => ({ id: "cars", lanes: [{ ...lane, ...patch }] });
  const planks = (patch: object) => ({
    id: "turning-planks",
    restSeconds: 5,
    planks: [{ ...plank, ...patch }],
  });

  it.each<[string, unknown]>([
    ["walkers", walkers({})],
    ["walkers at the speed limit", walkers({ speed: 3 })],
    ["cars", cars({})],
    ["cars down a column", cars({ axis: "y", direction: 1, vehicle: "scooter" })],
    ["turning planks", planks({})],
    ["a plank that goes all the way round", planks({ directions: ["W", "N", "E", "S"] })],
    ["a plank of two tiles that comes back", planks({ length: 2, directions: ["N", "W"] })],
    ["an eruption", eruption],
    ["a gangplank", { ...gangplank }],
  ])("accepts %s", (_name, def) => {
    expect(messages(EnvMechanicDefSchema, def)).toBe("");
    expect(EnvMechanicDefSchema.parse(def)).toEqual(def);
  });

  it.each<[string, unknown]>([
    ["an unknown mechanic", { id: "flood" }],
    ["an unknown field", walkers({ colour: "red" })],
    ["no routes", { id: "walkers", routes: [] }],
    ["a route of one tile", walkers({ path: [{ x: 0, y: 4 }] })],
    [
      "a diagonal route",
      walkers({
        path: [
          { x: 0, y: 4 },
          { x: 3, y: 5 },
        ],
      }),
    ],
    [
      "a leg without length",
      walkers({
        path: [
          { x: 0, y: 4 },
          { x: 0, y: 4 },
        ],
      }),
    ],
    [
      "a path between tiles",
      walkers({
        path: [
          { x: 0.5, y: 4 },
          { x: 3.5, y: 4 },
        ],
      }),
    ],
    ["a walker that stands", walkers({ speed: 0 })],
    ["a walker that runs", walkers({ speed: 3.1 })],
    ["walkers all at once", walkers({ everySeconds: 0 })],
    ["a walker before play", walkers({ offsetSeconds: -1 })],
    ["walkers without a look", walkers({ looks: [] })],
    ["an unknown look", walkers({ looks: ["ghost"] })],
    ["no lanes", { id: "cars", lanes: [] }],
    ["a diagonal lane", cars({ axis: "z" })],
    ["a lane between rows", cars({ at: 5.5 })],
    ["a car that stands", cars({ direction: 0 })],
    ["cars all at once", cars({ everySeconds: 0 })],
    ["a car without time for its warning", cars({ offsetSeconds: 4.9 })],
    ["an unknown vehicle", cars({ vehicle: "tank" })],
    ["no planks", { id: "turning-planks", restSeconds: 5, planks: [] }],
    ["a plank that never rests", { id: "turning-planks", restSeconds: 0, planks: [plank] }],
    ["a plank of one tile", planks({ length: 1 })],
    ["a plank of four tiles", planks({ length: 4 })],
    ["a plank with one direction", planks({ directions: ["E"] })],
    ["a plank that jumps half a turn", planks({ directions: ["E", "W"] })],
    ["a plank that stays", planks({ directions: ["E", "E"] })],
    ["a plank that jumps back to its first direction", planks({ directions: ["N", "E", "S"] })],
    ["five directions", planks({ directions: ["N", "E", "S", "W", "N"] })],
    ["an early eruption", { ...eruption, firstSeconds: 14 }],
    ["eruptions every 35 s", { ...eruption, everySeconds: 35 }],
    ["three ember numbers", { ...eruption, embers: [1, 2, 3] }],
    ["five ember numbers", { ...eruption, embers: [1, 2, 3, 4, 5] }],
    ["an eruption without embers", { ...eruption, embers: [0, 2, 3, 4] }],
    ["eleven embers", { ...eruption, embers: [1, 2, 3, 11] }],
    ["half an ember", { ...eruption, embers: [1.5, 2, 3, 4] }],
  ])("refuses %s", (_name, def) => {
    fails(EnvMechanicDefSchema, def);
  });

  it("names what is wrong with a route and a plank", () => {
    const diagonal = [
      { x: 0, y: 4 },
      { x: 3, y: 5 },
    ];
    fails(EnvMechanicDefSchema, walkers({ path: diagonal }), "each leg must be straight");
    fails(EnvMechanicDefSchema, planks({ directions: ["E", "W"] }), "E to W is not a quarter turn");
  });

  it("lets a level have several mechanics, but each once", () => {
    const both = [walkers({}), cars({})];
    expect(messages(LevelDefSchema, { ...level, environment: both })).toBe("");
    fails(
      LevelDefSchema,
      { ...level, environment: [...both, walkers({})] },
      "duplicate environment mechanic walkers",
    );
  });
});
