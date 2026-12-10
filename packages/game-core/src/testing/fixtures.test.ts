import {
  CookwareDefSchema,
  IngredientDefSchema,
  LevelDefSchema,
  MAP_SYMBOLS,
  MapSymbolDefSchema,
  RecipeDefSchema,
  STATION_TYPES,
  StationTypeDefSchema,
  TUNING,
  TuningSchema,
  getCookware,
  listIngredients,
  listRecipes,
  parseEntry,
  type LevelDef,
  type RecipeDef,
  type Tuning,
} from "@kc/game-content";
import { describe, expect, it } from "vitest";
import {
  FIXTURE_COOKWARE,
  FIXTURE_INGREDIENTS,
  FIXTURE_MAP_SYMBOLS,
  FIXTURE_RECIPES,
  FIXTURE_STATION_TYPES,
  FIXTURE_TUNING,
  LEVEL_KITCHEN,
  LEVEL_OPEN,
  LEVEL_WATER,
  withLevel,
  withMenu,
} from "./fixtures";

const LEVELS: readonly LevelDef[] = [LEVEL_OPEN, LEVEL_KITCHEN, LEVEL_WATER];

describe("fixture levels", () => {
  it.each(LEVELS.map((l) => [l.id, l] as const))("%s has a rectangular grid", (_id, level) => {
    const width = level.grid[0]?.length ?? 0;
    expect(width).toBeGreaterThan(0);
    for (const row of level.grid) expect(row.length).toBe(width);
  });

  it.each(LEVELS.map((l) => [l.id, l] as const))(
    "%s has spawns 1 to 4 exactly once",
    (_id, level) => {
      const text = level.grid.join("");
      for (const spawn of ["1", "2", "3", "4"]) {
        expect(text.split(spawn).length - 1).toBe(1);
      }
    },
  );

  it.each(LEVELS.map((l) => [l.id, l] as const))("%s defines every crate letter", (_id, level) => {
    const letters = new Set(level.grid.join("").match(/[a-z]/g) ?? []);
    for (const letter of letters) expect(level.crates).toHaveProperty(letter);
  });

  it("keeps the ids, sizes and grids later tasks rely on", () => {
    expect(LEVEL_OPEN.id).toBe("fx-open");
    expect(LEVEL_KITCHEN.id).toBe("fx-kitchen");
    expect(LEVEL_WATER.id).toBe("fx-water");
    expect([LEVEL_OPEN.grid[0]?.length, LEVEL_OPEN.grid.length]).toEqual([7, 7]);
    expect([LEVEL_KITCHEN.grid[0]?.length, LEVEL_KITCHEN.grid.length]).toEqual([10, 9]);
    expect([LEVEL_WATER.grid[0]?.length, LEVEL_WATER.grid.length]).toEqual([9, 6]);
    expect(LEVEL_OPEN.grid[3]?.[3]).toBe("C");
    expect(LEVEL_KITCHEN.grid[7]).toBe("#CKDTXbuS#");
    expect(LEVEL_WATER.grid[2]?.[4]).toBe("=");
    for (const level of LEVELS) {
      expect(level.nameKey).toBe(`level.${level.id}`);
      expect(level.testOnly).toBe(true);
    }
  });

  it("puts every profile override on a plain counter", () => {
    for (const level of LEVELS) {
      for (const n of ["2", "3", "4"] as const) {
        for (const o of level.profiles[n].extraStations) {
          expect(level.grid[o.y]?.[o.x]).toBe("C");
        }
      }
    }
  });
});

describe("fixture tuning", () => {
  it("holds the contract values", () => {
    expect(FIXTURE_TUNING).toEqual({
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
      extinguisherRange: 2.0,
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
      tipHigh: 12,
      tipMid: 8,
      tipLow: 4,
      maxCombo: 4,
      expiryPenalty: 10,
    });
  });
});

describe("fixture ingredients, cookware and recipes", () => {
  it("has 18 ingredients, 3 cookware and 6 recipes", () => {
    expect(FIXTURE_INGREDIENTS).toHaveLength(18);
    expect(FIXTURE_COOKWARE.map((c) => [c.id, c.method, c.capacity])).toEqual([
      ["pot", "boil", 4],
      ["pan", "fry", 1],
      ["steamer", "steam", 2],
    ]);
    expect(FIXTURE_RECIPES.map((r) => r.id)).toEqual([
      "banh-mi",
      "fried-rice",
      "pho-bo",
      "spring-rolls",
      "ramen",
      "curry-rice",
    ]);
  });

  it("gives egg both fry and boil, and rice paper no transitions", () => {
    const byId = new Map(FIXTURE_INGREDIENTS.map((i) => [i.id, i]));
    expect(byId.get("egg")?.transitions).toEqual([
      { via: "fry", from: "raw", to: "cooked", seconds: 6 },
      { via: "boil", from: "raw", to: "cooked", seconds: 7 },
    ]);
    expect(byId.get("rice-paper")?.transitions).toEqual([]);
  });

  // One row per fixture recipe, all of them: a recipe added later is checked without editing this.
  it.each(FIXTURE_RECIPES.map((r) => [r.id, r] as const))(
    "can make every component of %s",
    (_id, recipe) => {
      const byId = new Map(FIXTURE_INGREDIENTS.map((i) => [i.id, i]));
      expect(recipe.components.length).toBeGreaterThan(0);
      for (const c of recipe.components) {
        const ing = byId.get(c.ingredient);
        expect(ing, `${recipe.id}: ${c.ingredient}`).toBeDefined();
        if (c.state === "cooked") {
          expect(c.method, `${recipe.id}: ${c.ingredient}`).toBeDefined();
          const ok = ing?.transitions.some((t) => t.via === c.method && t.to === "cooked");
          expect(ok, `${recipe.id}: ${c.ingredient} by ${c.method}`).toBe(true);
        }
      }
    },
  );
});

describe("fixtures that claim to be copies of the real content equal it", () => {
  // track-core.md: "The tuning values equal today's TUNING; the ingredients, cookware and recipes
  // equal today's content data". A re-tune of the content fails here on purpose: decide whether the
  // fixture follows (and fix the tests that restate its numbers) or stops claiming to be a copy.
  it("tuning", () => {
    expect(FIXTURE_TUNING).toEqual(TUNING);
  });

  it("ingredients, in content order", () => {
    expect(FIXTURE_INGREDIENTS).toEqual(listIngredients());
  });

  it("cookware", () => {
    expect(FIXTURE_COOKWARE).toEqual(FIXTURE_COOKWARE.map((c) => getCookware(c.id)));
    expect(FIXTURE_COOKWARE.map((c) => c.id)).toEqual(["pot", "pan", "steamer"]);
  });

  it("recipes, in content order", () => {
    expect(FIXTURE_RECIPES).toEqual(listRecipes());
  });
});

describe("fixtures are deep-frozen", () => {
  const ROOTS: [string, unknown][] = [
    ["FIXTURE_TUNING", FIXTURE_TUNING],
    ["FIXTURE_MAP_SYMBOLS", FIXTURE_MAP_SYMBOLS],
    ["FIXTURE_STATION_TYPES", FIXTURE_STATION_TYPES],
    ["FIXTURE_INGREDIENTS", FIXTURE_INGREDIENTS],
    ["FIXTURE_COOKWARE", FIXTURE_COOKWARE],
    ["FIXTURE_RECIPES", FIXTURE_RECIPES],
    ...LEVELS.map((l): [string, unknown] => [l.id, l]),
  ];

  it.each(ROOTS)("%s, at every depth", (name, root) => {
    const open: string[] = [];
    const visit = (value: unknown, path: string): void => {
      if (typeof value !== "object" || value === null) return;
      if (!Object.isFrozen(value)) open.push(path);
      for (const [k, v] of Object.entries(value)) visit(v, `${path}.${k}`);
    };
    visit(root, name);
    expect(open).toEqual([]);
  });

  it("throws on a write, in strict mode, instead of changing the fixture", () => {
    expect(() => {
      (FIXTURE_TUNING as Tuning).walkSpeed = 1;
    }).toThrow(TypeError);
    expect(() => {
      LEVEL_KITCHEN.grid.push("#");
    }).toThrow(TypeError);
    expect(() => {
      LEVEL_KITCHEN.profiles["2"].recipeWeights["ramen"] = 9;
    }).toThrow(TypeError);
    expect(() => {
      LEVEL_OPEN.menu[0] = "ramen";
    }).toThrow(TypeError);
    const recipe = FIXTURE_RECIPES[0] as RecipeDef;
    expect(() => {
      recipe.components.splice(0, 1);
    }).toThrow(TypeError);
    expect(FIXTURE_TUNING.walkSpeed).toBe(4.2);
    expect(LEVEL_KITCHEN.grid).toHaveLength(9);
    expect(LEVEL_OPEN.menu).toEqual(["fried-rice"]);
    expect(recipe.components).toHaveLength(4);
  });

  it("leaves copies made with withMenu and withLevel writable at the top", () => {
    const level = withLevel(LEVEL_OPEN, { durationSeconds: 60 });
    level.durationSeconds = 61;
    expect(level.durationSeconds).toBe(61);
    expect(LEVEL_OPEN.durationSeconds).toBe(5);
  });
});

describe("withMenu and withLevel", () => {
  it("restricts the menu and weights without touching the original", () => {
    const before = JSON.stringify(LEVEL_KITCHEN);
    const level = withMenu(LEVEL_KITCHEN, ["fried-rice"]);
    expect(level.menu).toEqual(["fried-rice"]);
    for (const n of ["2", "3", "4"] as const) {
      expect(level.profiles[n].recipeWeights).toEqual({ "fried-rice": 1 });
      expect(level.profiles[n].maxActiveOrders).toBe(LEVEL_KITCHEN.profiles[n].maxActiveOrders);
    }
    expect(JSON.stringify(LEVEL_KITCHEN)).toBe(before);
  });

  it("uses the given weights", () => {
    const level = withMenu(LEVEL_KITCHEN, ["ramen", "banh-mi"], { ramen: 3, "banh-mi": 1 });
    expect(level.profiles["4"].recipeWeights).toEqual({ ramen: 3, "banh-mi": 1 });
  });

  it("replaces the given fields only", () => {
    const before = JSON.stringify(LEVEL_OPEN);
    const level = withLevel(LEVEL_OPEN, { durationSeconds: 60 });
    expect(level.durationSeconds).toBe(60);
    expect(level.grid).toEqual(LEVEL_OPEN.grid);
    expect(JSON.stringify(LEVEL_OPEN)).toBe(before);
  });
});

describe("fixtures pass the content schemas", () => {
  it("tuning", () => {
    expect(() => parseEntry(TuningSchema, FIXTURE_TUNING, "tuning")).not.toThrow();
  });

  it("ingredients, cookware and recipes", () => {
    for (const i of FIXTURE_INGREDIENTS) parseEntry(IngredientDefSchema, i, i.id);
    for (const c of FIXTURE_COOKWARE) parseEntry(CookwareDefSchema, c, c.id);
    for (const r of FIXTURE_RECIPES) parseEntry(RecipeDefSchema, r, r.id);
  });

  it("map symbols and station types", () => {
    for (const [symbol, def] of Object.entries(FIXTURE_MAP_SYMBOLS)) {
      parseEntry(MapSymbolDefSchema, def, symbol);
    }
    for (const def of Object.values(FIXTURE_STATION_TYPES)) {
      parseEntry(StationTypeDefSchema, def, def.type);
    }
  });

  it("levels", () => {
    for (const level of [...LEVELS, withMenu(LEVEL_KITCHEN, ["fried-rice"])]) {
      expect(() => parseEntry(LevelDefSchema, level, level.id)).not.toThrow();
    }
  });

  it("map symbols and station types equal the content tables", () => {
    expect(Object.keys(FIXTURE_MAP_SYMBOLS)).toHaveLength(22);
    expect(FIXTURE_MAP_SYMBOLS).toEqual(MAP_SYMBOLS);
    expect(FIXTURE_STATION_TYPES).toEqual(STATION_TYPES);
  });
});
