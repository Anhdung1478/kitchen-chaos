import { listLevels } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import css from "./tokens.css?raw";
import {
  CHEF_COLORS,
  CHEF_FALLBACK_COLOR,
  MAP_FALLBACK_COLOR,
  HUD_SAFE_AREA,
  MAP_COLORS,
  LEVEL_MAP_THEMES,
  MOTION_MS,
  SLOT_COLORS,
  slotColor,
} from "./theme";

function cssValue(name: string): string | undefined {
  const match = new RegExp(`${name}:\\s*([^;]+);`, "i").exec(css);
  return match?.[1]?.trim();
}

describe("theme mirrors tokens.css", () => {
  it("named constants", () => {
    expect(cssValue("--kc-chef-fallback")?.toLowerCase()).toBe(CHEF_FALLBACK_COLOR.toLowerCase());
    expect(cssValue("--kc-map-counter")?.toLowerCase()).toBe(MAP_FALLBACK_COLOR.toLowerCase());
  });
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

function cssNumber(name: string, unit: "ms" | "px"): number {
  const value = cssValue(name);
  if (value === undefined) {
    throw new Error(`Missing token ${name}`);
  }
  const match = new RegExp(`^(\\d+(?:\\.\\d+)?)${unit}$`).exec(value);
  if (!match?.[1]) {
    throw new Error(`Token ${name} is not a ${unit} value: ${value}`);
  }
  return Number(match[1]);
}

describe("motion and HUD tokens", () => {
  it.each(Object.entries(MOTION_MS))("motion %s", (name, ms) => {
    expect(cssNumber(`--kc-dur-${name}`, "ms")).toBe(ms);
  });
  it.each(Object.entries(HUD_SAFE_AREA))("hud %s", (name, px) => {
    expect(cssNumber(`--kc-hud-${name}`, "px")).toBe(px);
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

describe("LEVEL_MAP_THEMES", () => {
  it("has colours of its own for every theme of the campaign", () => {
    const themes = [...new Set(listLevels().map((level) => level.theme))];
    expect(themes.filter((theme) => !(theme in LEVEL_MAP_THEMES))).toEqual([]);
  });
});
