import { CHEFS, listIngredients, listLevels, listRecipes, STATION_TYPES } from "@kc/game-content";
import { FIELD_ERROR_CODES, SOCKET_ERROR_CODES } from "@kc/shared";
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

const EXTRA_ERROR_CODES = [
  "validation",
  "username_taken",
  "email_taken",
  "invalid_credentials",
  "too_many_attempts",
  "network",
  "timeout",
  "unknown",
];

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
    [...SOCKET_ERROR_CODES, ...EXTRA_ERROR_CODES].forEach((c) => has(`error.${c}`));
  });

  it("covers the field error codes shared with the server", () => {
    // "invalid" is the shared catch-all; labels.ts shows error.unknown for it.
    FIELD_ERROR_CODES.filter((c) => c !== "invalid").forEach((c) => has(`fieldError.${c}`));
  });
});

describe("dish names", () => {
  it("pins the names of the six dishes", () => {
    expect(
      Object.fromEntries(
        ["pho-bo", "banh-mi", "fried-rice", "ramen", "spring-rolls", "curry-rice"].map((id) => [
          id,
          [tEn(`recipe.${id}` as "recipe.ramen"), tVi(`recipe.${id}` as "recipe.ramen")],
        ]),
      ),
    ).toEqual({
      "pho-bo": ["Phở bò", "Phở bò"],
      "banh-mi": ["Bánh mì", "Bánh mì"],
      "fried-rice": ["Fried rice", "Cơm chiên"],
      ramen: ["Ramen", "Mì ramen"],
      "spring-rolls": ["Fresh spring rolls", "Gỏi cuốn"],
      "curry-rice": ["Curry rice", "Cơm cà ri"],
    });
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
