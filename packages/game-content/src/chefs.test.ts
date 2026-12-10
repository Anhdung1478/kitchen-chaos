import { describe, expect, it } from "vitest";
import { CHEFS, SLOT_COLORS } from "./chefs";
import { ChefDefSchema, parseList } from "./schema";

const TABLE = [
  ["tomato", "#d9402f", "tall", "round-eyes"],
  ["basil", "#3f9d4a", "puffy", "sleepy-eyes"],
  ["blueberry", "#3f6fd8", "bandana", "big-smile"],
  ["mango", "#f2b72c", "beret", "freckles"],
  ["taro", "#7b4fb5", "tall-leaf", "glasses"],
  ["peach", "#f28c4a", "headband", "rosy-cheeks"],
] as const;

describe("CHEFS", () => {
  it("lists the six chefs in registry order", () => {
    expect(CHEFS.map((c) => c.id)).toEqual(TABLE.map((r) => r[0]));
  });

  it.each(TABLE)("%s matches the table", (id, uniformColor, hat, face) => {
    expect(CHEFS.find((c) => c.id === id)).toEqual({
      id,
      nameKey: `chef.${id}`,
      uniformColor,
      hat,
      face,
    });
  });

  it("has distinct hats, faces and colours", () => {
    for (const key of ["hat", "face", "uniformColor"] as const) {
      expect(new Set(CHEFS.map((c) => c[key])).size).toBe(6);
    }
  });

  it("is frozen", () => {
    expect(Object.isFrozen(CHEFS)).toBe(true);
    expect(Object.isFrozen(CHEFS[0])).toBe(true);
  });

  it("names the entry when a chef literal is malformed", () => {
    expect(() =>
      parseList(ChefDefSchema, [{ id: "bad", nameKey: "chef.bad", uniformColor: "red" }], "chef"),
    ).toThrow('chef "bad"');
  });
});

describe("SLOT_COLORS", () => {
  it("is coral, sky, lime, sun indexed by slot", () => {
    expect(SLOT_COLORS.map((s) => s.id)).toEqual(["coral", "sky", "lime", "sun"]);
    SLOT_COLORS.forEach((s, i) => expect(s.slot).toBe(i));
    expect(SLOT_COLORS.map((s) => s.color)).toEqual(["#ff6b5e", "#4cb4f5", "#8bd43a", "#ffc933"]);
  });
});
