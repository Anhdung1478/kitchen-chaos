import {
  CHAPTERS,
  CHEFS,
  listIngredients,
  listLevels,
  listRecipes,
  STATION_TYPES,
  UPCOMING_CHAPTERS,
  UPCOMING_LEVELS,
} from "@kc/game-content";
import { API_ERROR_CODES, FIELD_ERROR_CODES, SOCKET_ERROR_CODES } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { en } from "./en";
import { itemLabel } from "./labels";
import { createTFrom } from "./translate";
import { vi } from "./vi";

function leaves(node: unknown, prefix = ""): [string, unknown][] {
  if (typeof node !== "object" || node === null) return [[prefix, node]];
  return Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

const enLeaves = new Map(leaves(en));
const viLeaves = new Map(leaves(vi));
const placeholders = (s: string): string[] =>
  [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();

const tEn = createTFrom(en, "en");
const tVi = createTFrom(vi, "vi");

const CLIENT_ERROR_CODES = ["network", "timeout", "unknown"];

describe("catalogue shape", () => {
  it("has the same keys in en and vi", () => {
    expect([...viLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());
  });

  it("holds a non-empty string in every leaf", () => {
    for (const [catalogue, map] of [
      ["en", enLeaves],
      ["vi", viLeaves],
    ] as const) {
      for (const [key, value] of map) {
        expect(typeof value, `${catalogue}.${key}`).toBe("string");
        expect((value as string).trim().length, `${catalogue}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("uses the same {placeholders} in en and vi", () => {
    for (const [key, value] of enLeaves) {
      expect(placeholders(viLeaves.get(key) as string), key).toEqual(placeholders(value as string));
    }
  });
});

describe("game data coverage", () => {
  const has = (key: string): void => {
    expect(tEn.has(key), `en ${key}`).toBe(true);
    expect(tVi.has(key), `vi ${key}`).toBe(true);
  };

  it("names every ingredient", () => {
    const ids = listIngredients().map((i) => i.id);
    expect(ids).toHaveLength(18);
    ids.forEach((id) => has(`ingredient.${id}`));
  });

  it("names every recipe", () => {
    const ids = listRecipes().map((r) => r.id);
    expect(ids).toHaveLength(37);
    ids.forEach((id) => has(`recipe.${id}`));
  });

  it("names every level, test level included, with a blurb", () => {
    const ids = listLevels({ includeTest: true }).map((l) => l.id);
    expect(ids.length).toBeGreaterThan(1);
    ids.forEach((id) => {
      has(`level.${id}`);
      has(`levelBlurb.${id}`);
    });
  });

  it("names every chapter", () => {
    expect(CHAPTERS).toHaveLength(3);
    CHAPTERS.forEach((c) => has(c.nameKey));
  });

  it("names the chapters and stages that are not open yet, each with a blurb", () => {
    expect(UPCOMING_CHAPTERS).toHaveLength(3);
    UPCOMING_CHAPTERS.forEach((c) => has(c.nameKey));
    expect(UPCOMING_LEVELS).toHaveLength(15);
    UPCOMING_LEVELS.forEach((l) => {
      has(`level.${l.id}`);
      has(`levelBlurb.${l.id}`);
    });
  });

  it("has the messages of a knock-out and an eruption", () => {
    has("hud.knockedOut");
    has("hud.eruption");
  });

  it.each([
    ["en", en],
    ["vi", vi],
  ] as const)("gives no two levels the same name in %s", (_, catalogue) => {
    const names = Object.values(catalogue.level);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it("names every chef", () => {
    expect(CHEFS).toHaveLength(6);
    CHEFS.forEach((c) => has(`chef.${c.id}`));
  });

  it("names stations, states, methods, equipment and errors", () => {
    const stations = Object.keys(STATION_TYPES);
    expect(stations).toHaveLength(11);
    stations.forEach((s) => has(`station.${s}`));
    ["raw", "chopped", "cooked", "burnt"].forEach((s) => {
      has(`state.${s}`);
      has(`stateAdj.${s}`);
    });
    ["boil", "fry", "grill", "steam"].forEach((m) => has(`method.${m}`));
    ["pot", "pan", "steamer", "plate", "bowl", "extinguisher", "dirty-stack"].forEach((e) =>
      has(`equipment.${e}`),
    );
    expect(SOCKET_ERROR_CODES).toHaveLength(16);
    [...SOCKET_ERROR_CODES, ...API_ERROR_CODES, ...CLIENT_ERROR_CODES].forEach((c) =>
      has(`error.${c}`),
    );
  });

  it("covers the field error codes shared with the server", () => {
    FIELD_ERROR_CODES.forEach((c) => has(`fieldError.${c}`));
    has("fieldError.invalid_chars_other");
  });
});

describe("dish names", () => {
  it("pins the names of the 37 dishes", () => {
    expect(en.recipe).toEqual({
      "banh-mi-pork": "Pork bánh mì",
      "banh-mi-egg": "Egg bánh mì",
      "banh-mi-pork-lettuce": "Pork & lettuce bánh mì",
      "banh-mi-pork-cucumber": "Pork & cucumber bánh mì",
      "banh-mi-egg-cucumber": "Egg & cucumber bánh mì",
      "banh-mi-veggie": "Veggie bánh mì",
      "banh-mi": "Special bánh mì",
      "banh-mi-pork-egg": "Pork & egg bánh mì",
      "rice-egg": "Egg rice",
      "rice-pork": "Grilled pork rice",
      "fried-rice-carrot": "Carrot fried rice",
      "fried-rice-onion": "Onion fried rice",
      "rice-pork-cucumber": "Pork & cucumber rice",
      "fried-rice": "Special fried rice",
      "rice-pork-egg": "Pork & egg rice",
      "pho-plain": "Plain phở",
      "pho-beef": "Beef phở",
      "pho-chicken": "Chicken phở",
      "pho-bo": "Special beef phở",
      "pho-chicken-herbs": "Special chicken phở",
      "rolls-shrimp": "Shrimp rolls",
      "rolls-shrimp-lettuce": "Shrimp & lettuce rolls",
      "rolls-veggie": "Veggie rolls",
      "rolls-pork": "Grilled pork rolls",
      "spring-rolls": "Fresh spring rolls",
      "rolls-pork-noodles": "Pork & noodle rolls",
      "ramen-plain": "Plain ramen",
      "ramen-egg": "Egg ramen",
      "ramen-chicken": "Chicken ramen",
      "ramen-shrimp": "Shrimp ramen",
      ramen: "Special ramen",
      "ramen-shrimp-egg": "Shrimp & egg ramen",
      "curry-plain": "Curry rice",
      "curry-chicken": "Chicken curry",
      "curry-potato": "Potato curry",
      "curry-rice": "Chicken & potato curry",
      "curry-veggie": "Veggie curry",
    });
    expect(vi.recipe).toEqual({
      "banh-mi-pork": "Bánh mì thịt",
      "banh-mi-egg": "Bánh mì trứng",
      "banh-mi-pork-lettuce": "Bánh mì thịt xà lách",
      "banh-mi-pork-cucumber": "Bánh mì thịt dưa chuột",
      "banh-mi-egg-cucumber": "Bánh mì trứng dưa chuột",
      "banh-mi-veggie": "Bánh mì rau",
      "banh-mi": "Bánh mì đặc biệt",
      "banh-mi-pork-egg": "Bánh mì thịt trứng",
      "rice-egg": "Cơm trứng",
      "rice-pork": "Cơm thịt nướng",
      "fried-rice-carrot": "Cơm chiên cà rốt",
      "fried-rice-onion": "Cơm chiên hành",
      "rice-pork-cucumber": "Cơm thịt nướng dưa chuột",
      "fried-rice": "Cơm chiên thập cẩm",
      "rice-pork-egg": "Cơm thịt nướng trứng",
      "pho-plain": "Phở không người lái",
      "pho-beef": "Phở bò",
      "pho-chicken": "Phở gà",
      "pho-bo": "Phở bò đặc biệt",
      "pho-chicken-herbs": "Phở gà đặc biệt",
      "rolls-shrimp": "Cuốn tôm",
      "rolls-shrimp-lettuce": "Cuốn tôm xà lách",
      "rolls-veggie": "Cuốn chay",
      "rolls-pork": "Cuốn thịt nướng",
      "spring-rolls": "Gỏi cuốn",
      "rolls-pork-noodles": "Cuốn thịt nướng bún",
      "ramen-plain": "Mì nước",
      "ramen-egg": "Mì trứng",
      "ramen-chicken": "Mì gà",
      "ramen-shrimp": "Mì tôm tươi",
      ramen: "Mì ramen đặc biệt",
      "ramen-shrimp-egg": "Mì tôm trứng",
      "curry-plain": "Cơm cà ri",
      "curry-chicken": "Cà ri gà",
      "curry-potato": "Cà ri khoai tây",
      "curry-rice": "Cà ri gà khoai tây",
      "curry-veggie": "Cà ri chay",
    });
  });
});

describe("Vietnamese terminology", () => {
  // These speak of a plank they have already named, so "ván" stands alone.
  const PLANK_TEXTS = new Set([
    "howto.tips.turningPlank",
    "levelBlurb.first-flight",
    "levelBlurb.two-planks",
  ]);

  it("says đầu bếp and trận, never bếp trưởng or ván", () => {
    for (const [key, value] of viLeaves) {
      // "cầu ván" is a gangplank and "tấm ván" a plank, neither a match.
      if (PLANK_TEXTS.has(key)) continue;
      const text = (value as string).replace(/(cầu|tấm) ván/gi, "");
      expect(text, key).not.toMatch(/bếp trưởng/i);
      expect(text, key).not.toMatch(/(^|[^\p{L}])ván([^\p{L}]|$)/iu);
    }
  });
});

describe("Vietnamese is translated", () => {
  // Proper names and symbols that read the same in both languages.
  const SAME_BY_DESIGN = new Set([
    "common.appName",
    "common.ok",
    "common.languageName.en",
    "common.languageName.vi",
    "auth.register.email",
    "menu.joinCodePlaceholder",
    "hud.combo",
    "hud.comboUp",
    "hud.penalty",
    "hud.points",
    "hud.stackCount",
    "family.banh-mi",
    "family.pho",
  ]);

  it("leaves no string identical to English outside the allow-list", () => {
    const same = [...enLeaves]
      .filter(([key, value]) => viLeaves.get(key) === value && !SAME_BY_DESIGN.has(key))
      .map(([key]) => key);
    expect(same).toEqual([]);
  });

  it("keeps the allow-list honest", () => {
    for (const key of SAME_BY_DESIGN) expect(viLeaves.get(key), key).toBe(enLeaves.get(key));
  });
});

describe("itemLabel with the real catalogue", () => {
  it("names chopped and cooked items", () => {
    expect(itemLabel(tVi, "carrot", "chopped")).toBe("Cà rốt thái");
    expect(itemLabel(tEn, "carrot", "chopped")).toBe("Chopped Carrot");
    expect(itemLabel(tVi, "rice", "cooked")).toBe("Cơm");
    expect(itemLabel(tVi, "egg", "cooked", "fry")).toBe("Trứng chiên");
  });
});
