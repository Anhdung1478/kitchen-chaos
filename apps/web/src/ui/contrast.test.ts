import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

const INK = "#3B2A1E";
const INK_600 = "#6E5038";
const WHITE = "#FFFFFF";
const CREAM = { 50: "#FFF8EC", 100: "#FDEFD6", 200: "#F7E1BC" };
const SLOTS = ["#FF7A66", "#4DB2F0", "#9ED24A", "#FFC933"];

describe("contrastRatio", () => {
  it("matches the documented values", () => {
    expect(contrastRatio(INK, CREAM[50])).toBeCloseTo(12.95, 1);
    expect(contrastRatio(WHITE, "#C8392C")).toBeCloseTo(5.15, 1);
  });

  it("is symmetric", () => {
    expect(contrastRatio(INK, CREAM[50])).toBe(contrastRatio(CREAM[50], INK));
  });
});

describe("colour table text pairs", () => {
  const AA: [string, string, string][] = [
    ["ink-800 on cream-50", INK, CREAM[50]],
    ["ink-800 on cream-100", INK, CREAM[100]],
    ["ink-800 on cream-200", INK, CREAM[200]],
    ["ink-600 on cream-100", INK_600, CREAM[100]],
    ["ink-600 on cream-200", INK_600, CREAM[200]],
    ["white on tomato-600", WHITE, "#C8392C"],
    ["white on basil-600", WHITE, "#2E7D3E"],
    ["white on blueberry-600", WHITE, "#2F64C9"],
    ["white on chili-700", WHITE, "#B3261E"],
    ["ink on yolk-400", INK, "#FFC933"],
    ["chili-700 on cream-50", "#B3261E", CREAM[50]],
    ["blueberry-600 on cream-50", "#2F64C9", CREAM[50]],
    ...SLOTS.map((slot): [string, string, string] => [`ink on slot ${slot}`, INK, slot]),
  ];

  it.each(AA)("%s is at least 4.5", (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["white on tomato-500", "#D64535"],
    ["white on basil-500", "#34894A"],
  ])("%s is at least 3 (large text)", (_name, bg) => {
    expect(contrastRatio(WHITE, bg)).toBeGreaterThanOrEqual(3);
  });
});
