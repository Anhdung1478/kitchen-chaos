import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
/** The value of a colour token, so the pairs below are the ones the UI shows. */
function token(name: string): string {
  return new RegExp(`--kc-${name}:\\s*(#[0-9a-f]{6})`).exec(read("./tokens.css"))?.[1] ?? "";
}

const INK = token("ink-800");
const INK_600 = token("ink-600");
const WHITE = token("white");
const CREAM = { 50: token("cream-50"), 100: token("cream-100"), 200: token("cream-200") };
const SLOTS = ["coral", "sky", "lime", "sun"].map((slot) => token(`slot-${slot}`));

describe("contrastRatio", () => {
  it("matches the documented values", () => {
    expect(contrastRatio(INK, CREAM[50])).toBeCloseTo(14.78, 1);
    expect(contrastRatio(WHITE, token("tomato-600"))).toBeCloseTo(5.07, 1);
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
    ["white on tomato-600", WHITE, token("tomato-600")],
    ["white on basil-600", WHITE, token("basil-600")],
    ["white on blueberry-600", WHITE, token("blueberry-600")],
    ["white on chili-700", WHITE, token("chili-700")],
    ["ink on yolk-400", INK, token("yolk-400")],
    ["chili-700 on cream-50", token("chili-700"), CREAM[50]],
    ["blueberry-600 on cream-50", token("blueberry-600"), CREAM[50]],
    ...SLOTS.map((slot): [string, string, string] => [`ink on slot ${slot}`, INK, slot]),
  ];

  it.each(AA)("%s is at least 4.5", (_name, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["white on tomato-500", token("tomato-500")],
    ["white on basil-500", token("basil-500")],
  ])("%s is at least 3 (large text)", (_name, bg) => {
    expect(contrastRatio(WHITE, bg)).toBeGreaterThanOrEqual(3);
  });
});

describe("the action prompt", () => {
  it("keeps ink on its face at 4.5 or more even over pure black", () => {
    const rule =
      /\.prompt\s*\{([^}]*)\}/.exec(read("../screens/hud/WorldLabels.module.css"))?.[1] ?? "";
    expect(rule).not.toMatch(/opacity|backdrop-filter/);
    const share = Number(
      /background: color-mix\(in srgb, var\(--kc-cream-50\) (\d+)%, transparent\)/.exec(rule)?.[1],
    );
    const cream = parseInt(CREAM[50].slice(1), 16);
    const overBlack = [16, 8, 0]
      .map((shift) => Math.round((((cream >> shift) & 255) * share) / 100))
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("");
    const ratio = contrastRatio(INK, `#${overBlack}`);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(ratio).toBeCloseTo(10.5, 1); // the figure in the stylesheet's comment
  });
});
