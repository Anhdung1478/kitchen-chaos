import { describe, expect, it } from "vitest";
import css from "./tokens.css?raw";
import { CHEF_COLORS, MAP_COLORS, SLOT_COLORS, slotColor } from "./theme";

function cssValue(name: string): string | undefined {
  const match = new RegExp(`${name}:\\s*([^;]+);`, "i").exec(css);
  return match?.[1]?.trim();
}

describe("theme mirrors tokens.css", () => {
  it.each(Object.entries(SLOT_COLORS))("slot %s", (name, hex) => {
    expect(cssValue(`--kc-slot-${name}`)?.toLowerCase()).toBe(hex.toLowerCase());
  });
  it.each(Object.entries(CHEF_COLORS))("chef %s", (name, hex) => {
    expect(cssValue(`--kc-chef-${name}`)?.toLowerCase()).toBe(hex.toLowerCase());
  });
  it.each(Object.entries(MAP_COLORS))("map %s", (name, hex) => {
    expect(cssValue(`--kc-map-${name}`)?.toLowerCase()).toBe(hex.toLowerCase());
  });
});

describe("slotColor", () => {
  it("returns the slot colour", () => {
    expect(slotColor(2)).toBe("#9ED24A");
  });
  it("throws outside 0..3", () => {
    expect(() => slotColor(4)).toThrow();
    expect(() => slotColor(-1)).toThrow();
  });
});
