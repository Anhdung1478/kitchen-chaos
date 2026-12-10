import { CHEFS, listIngredients, listLevels, listRecipes, STATION_TYPES } from "@kc/game-content";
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

  it("names every recipe, with a subtitle", () => {
    const ids = listRecipes().map((r) => r.id);
    expect(ids).toHaveLength(6);
    ids.forEach((id) => {
      has(`recipe.${id}`);
      has(`recipeSubtitle.${id}`);
    });
  });

  it("names every level, test level included, with a blurb", () => {
    const ids = listLevels({ includeTest: true }).map((l) => l.id);
    expect(ids).toHaveLength(4);
    ids.forEach((id) => {
      has(`level.${id}`);
      has(`levelBlurb.${id}`);
    });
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
    expect(SOCKET_ERROR_CODES).toHaveLength(14);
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
  it("pins the names of the six dishes", () => {
    const dishes = {
      "pho-bo": "Phở bò",
      "banh-mi": "Bánh mì",
      "fried-rice": "Fried rice",
      ramen: "Ramen",
      "spring-rolls": "Fresh spring rolls",
      "curry-rice": "Curry rice",
    } as const;
    expect(en.recipe).toEqual(dishes);
    expect(vi.recipe).toEqual({
      "pho-bo": "Phở bò",
      "banh-mi": "Bánh mì",
      "fried-rice": "Cơm chiên",
      ramen: "Mì ramen",
      "spring-rolls": "Gỏi cuốn",
      "curry-rice": "Cơm cà ri",
    });
  });
});

describe("Vietnamese terminology", () => {
  it("says đầu bếp and trận, never bếp trưởng or ván", () => {
    for (const [key, value] of viLeaves) {
      // "cầu ván" is a gangplank, not a match.
      const text = (value as string).replace(/cầu ván/gi, "");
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
    "recipe.pho-bo",
    "recipe.banh-mi",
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
