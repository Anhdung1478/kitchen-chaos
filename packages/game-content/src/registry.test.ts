import { describe, expect, it } from "vitest";
import {
  CHEFS,
  MAP_SYMBOLS,
  SLOT_COLORS,
  STATION_TYPES,
  TUNING,
  getContainer,
  getCookware,
  itemKindOf,
  listIngredients,
  listLevels,
  listRecipes,
} from "./index";
import type { ContainerKind, CookwareId } from "./index";

// Copied from docs/plans/id-registry.md, in registry order.
const INGREDIENT_IDS = [
  "bread",
  "pork",
  "cucumber",
  "carrot",
  "onion",
  "rice",
  "egg",
  "soup-bones",
  "rice-noodles",
  "beef",
  "herbs",
  "rice-paper",
  "shrimp",
  "lettuce",
  "wheat-noodles",
  "chicken",
  "potato",
  "curry-block",
];
const RECIPE_IDS = [
  "banh-mi-pork",
  "banh-mi-egg",
  "banh-mi-pork-lettuce",
  "banh-mi-pork-cucumber",
  "banh-mi-egg-cucumber",
  "banh-mi-veggie",
  "banh-mi",
  "banh-mi-pork-egg",
  "rice-egg",
  "rice-pork",
  "fried-rice-carrot",
  "fried-rice-onion",
  "rice-pork-cucumber",
  "fried-rice",
  "rice-pork-egg",
  "pho-plain",
  "pho-beef",
  "pho-chicken",
  "pho-bo",
  "pho-chicken-herbs",
  "rolls-shrimp",
  "rolls-shrimp-lettuce",
  "rolls-veggie",
  "rolls-pork",
  "spring-rolls",
  "rolls-pork-noodles",
  "ramen-plain",
  "ramen-egg",
  "ramen-chicken",
  "ramen-shrimp",
  "ramen",
  "ramen-shrimp-egg",
  "curry-plain",
  "curry-chicken",
  "curry-potato",
  "curry-rice",
  "curry-veggie",
];
const LEVEL_IDS = [
  "first-grill",
  "frying-corner",
  "starter-kitchen",
  "pho-stall",
  "steam-corner",
  "narrow-alley",
  "busy-stalls",
  "night-market",
  "twin-decks",
  "moving-plank",
  "boiling-deck",
  "slow-simmer",
  "wide-water",
  "dinner-rush",
  "floating-restaurant",
  "street-corner",
  "crowded-pavement",
  "zebra-crossing",
  "two-way-street",
  "rush-hour",
  "first-flight",
  "two-planks",
  "three-baskets",
  "paper-windmill",
  "above-the-clouds",
  "warm-ground",
  "ash-rain",
  "hot-stones",
  "lava-river",
  "crater-kitchen",
  "test-kitchen",
];
const CHEF_IDS = ["tomato", "basil", "blueberry", "mango", "taro", "peach"];
const SLOT_COLOR_IDS = ["coral", "sky", "lime", "sun"];
const COOKWARE_IDS: CookwareId[] = ["pot", "pan", "steamer"];
const CONTAINER_IDS: ContainerKind[] = ["plate", "bowl"];
const STATION_TYPE_IDS = [
  "counter",
  "crate",
  "board",
  "stove",
  "grill",
  "sink",
  "dish-rack",
  "plate-stack",
  "bowl-stack",
  "dirty-return",
  "serving-window",
  "trash",
];
const MAP_SYMBOL_KEYS = [
  "#",
  ".",
  "~",
  "=",
  ":",
  "H",
  "+",
  "1",
  "2",
  "3",
  "4",
  "C",
  "X",
  "B",
  "U",
  "F",
  "M",
  "S",
  "G",
  "K",
  "R",
  "P",
  "W",
  "D",
  "O",
  "T",
];
const VIAS = ["chop", "boil", "fry", "grill", "steam"];
// The 31 keys of the Tuning interface (contracts.md §2.1).
const TUNING_KEYS = [
  "chefRadius",
  "walkSpeed",
  "acceleration",
  "dashSpeed",
  "dashSeconds",
  "dashCooldownSeconds",
  "chefPushFraction",
  "targetRange",
  "targetHalfAngleDeg",
  "dropReach",
  "extinguisherRange",
  "throwSpeed",
  "throwRange",
  "catchRadius",
  "burnWarnSeconds",
  "burnSeconds",
  "igniteSeconds",
  "fireSpreadSeconds",
  "extinguishSeconds",
  "dirtyReturnSeconds",
  "washSeconds",
  "equipmentRespawnSeconds",
  "countdownSeconds",
  "secondOrderDelaySeconds",
  "repeatRecipeWeightFactor",
  "disconnectDropSeconds",
  "walkerRadius",
  "walkerPushMax",
  "carSpeed",
  "carWarnSeconds",
  "carHitMargin",
  "knockoutSeconds",
  "plankTurnSeconds",
  "rumbleSeconds",
  "emberFallSeconds",
  "emberStaggerSeconds",
  "floorFireSeconds",
  "tipHigh",
  "tipMid",
  "tipLow",
  "maxCombo",
  "expiryPenalty",
];

const sorted = (xs: Iterable<string>): string[] => [...xs].sort();

describe("registry: ids", () => {
  it("has exactly the 18 ingredients, in registry order", () => {
    expect(listIngredients().map((i) => i.id)).toEqual(INGREDIENT_IDS);
  });

  it("has exactly the 37 recipes, in registry order", () => {
    expect(listRecipes().map((r) => r.id)).toEqual(RECIPE_IDS);
  });

  it("has exactly the 30 stages, test-kitchen last", () => {
    expect(listLevels({ includeTest: true }).map((l) => l.id)).toEqual(LEVEL_IDS);
  });

  it("has the 6 chef presets and the 4 slot colours in slot order", () => {
    expect(CHEFS.map((c) => c.id)).toEqual(CHEF_IDS);
    expect(SLOT_COLORS.map((s) => s.id)).toEqual(SLOT_COLOR_IDS);
    expect(SLOT_COLORS.map((s) => s.slot)).toEqual([0, 1, 2, 3]);
  });

  it("has the cookware with its methods and capacities, and the two containers", () => {
    expect(COOKWARE_IDS.map((id) => getCookware(id).id)).toEqual(COOKWARE_IDS);
    expect(COOKWARE_IDS.map((id) => getCookware(id).method)).toEqual(["boil", "fry", "steam"]);
    expect(COOKWARE_IDS.map((id) => getCookware(id).capacity)).toEqual([4, 1, 2]);
    expect(CONTAINER_IDS.map((id) => getContainer(id).id)).toEqual(CONTAINER_IDS);
    expect(CONTAINER_IDS.map((id) => getContainer(id).stack)).toEqual([
      "plate-stack",
      "bowl-stack",
    ]);
  });

  it("has exactly the 12 station types and the 26 map symbols", () => {
    expect(sorted(Object.keys(STATION_TYPES))).toEqual(sorted(STATION_TYPE_IDS));
    expect(sorted(Object.keys(MAP_SYMBOLS))).toEqual(sorted(MAP_SYMBOL_KEYS));
    expect(Object.keys(MAP_SYMBOLS)).toHaveLength(26);
    for (const [type, def] of Object.entries(STATION_TYPES)) expect(def.type).toBe(type);
  });

  it("uses only registered vias and states in every transition (22 in total)", () => {
    const all = listIngredients().flatMap((i) => i.transitions.map((t) => ({ id: i.id, t })));
    expect(all).toHaveLength(22);
    for (const { id, t } of all) {
      expect(VIAS, id).toContain(t.via);
      expect(["raw", "chopped"], id).toContain(t.from);
      expect(["chopped", "cooked"], id).toContain(t.to);
    }
  });

  it("uses only raw, chopped or cooked as a recipe component state", () => {
    for (const r of listRecipes()) {
      for (const c of r.components) expect(["raw", "chopped", "cooked"], r.id).toContain(c.state);
    }
  });

  it("uses exactly the five environment mechanics", () => {
    const ids = new Set(
      listLevels({ includeTest: true }).flatMap((l) => l.environment.map((e) => e.id)),
    );
    expect(sorted([...ids])).toEqual([
      "cars",
      "eruption",
      "gangplank",
      "turning-planks",
      "walkers",
    ]);
  });
});

describe("registry: item defs", () => {
  const DEFS = [
    ...INGREDIENT_IDS,
    ...COOKWARE_IDS,
    ...CONTAINER_IDS,
    "extinguisher",
    "dirty-stack",
  ];

  it("resolves exactly the 25 item defs", () => {
    expect(DEFS).toHaveLength(25);
    for (const id of INGREDIENT_IDS) expect(itemKindOf(id)).toBe("ingredient");
    for (const id of COOKWARE_IDS) expect(itemKindOf(id)).toBe("cookware");
    for (const id of CONTAINER_IDS) expect(itemKindOf(id)).toBe("container");
    expect(itemKindOf("extinguisher")).toBe("extinguisher");
    expect(itemKindOf("dirty-stack")).toBe("dirty-stack");
  });

  it("throws for every station type name and for burnt", () => {
    for (const def of [...STATION_TYPE_IDS, "burnt"]) {
      expect(() => itemKindOf(def), def).toThrow();
    }
  });
});

describe("registry: tuning", () => {
  it("has exactly the 42 keys of Tuning", () => {
    expect(sorted(Object.keys(TUNING))).toEqual(sorted(TUNING_KEYS));
    expect(TUNING_KEYS).toHaveLength(42);
  });
});

describe("registry: name keys and icons", () => {
  it("follows the i18n key patterns", () => {
    for (const i of listIngredients()) {
      expect(i.nameKey).toBe(`ingredient.${i.id}`);
      if (i.cookedNameKey !== undefined) expect(i.cookedNameKey).toBe(`ingredient.${i.id}.cooked`);
    }
    for (const r of listRecipes()) expect(r.nameKey).toBe(`recipe.${r.id}`);
    for (const l of listLevels({ includeTest: true })) expect(l.nameKey).toBe(`level.${l.id}`);
    for (const c of CHEFS) expect(c.nameKey).toBe(`chef.${c.id}`);
    for (const [type, def] of Object.entries(STATION_TYPES)) {
      expect(def.nameKey).toBe(`station.${type}`);
    }
    for (const id of COOKWARE_IDS) expect(getCookware(id).nameKey).toBe(`cookware.${id}`);
    for (const id of CONTAINER_IDS) expect(getContainer(id).nameKey).toBe(`container.${id}`);
  });

  it("gives every recipe the icon dish:<id>", () => {
    for (const r of listRecipes()) expect(r.icon).toBe(`dish:${r.id}`);
  });
});
