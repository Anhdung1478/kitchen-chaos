import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, relativeLuminance } from "./contrast";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
/** The value of a colour token, so the pairs below are the ones the UI shows. */
function token(name: string): string {
  return new RegExp(`--kc-${name}:\\s*(#[0-9a-f]{6})`).exec(read("./tokens.css"))?.[1] ?? "";
}

/** `#rrggbb` at `alpha` over an opaque colour. */
function over(top: string, alpha: number, below: string): string {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const base = channels(below);
  return `#${channels(top)
    .map((c, i) => Math.round(c * alpha + (base[i] ?? 0) * (1 - alpha)))
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** The row fill of a list, rgba(10, 8, 7, .45), over the light end of the plate. */
const ROW = over("#0a0807", 0.45, token("then-900"));

describe("contrastRatio", () => {
  it("matches the documented values", () => {
    expect(contrastRatio(token("egg-50"), token("then-900"))).toBeCloseTo(16.7, 1);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
  });

  it("is symmetric", () => {
    const [text, plate] = [token("egg-50"), token("then-900")];
    expect(contrastRatio(text, plate)).toBe(contrastRatio(plate, text));
  });
});

describe("the ground of text that stands on no plate", () => {
  it("is no lighter than then-600 over any picture, a white one too", () => {
    const wash = /--kc-wash:\s*rgba\(18, 12, 10, ([\d.]+)\)/.exec(read("./tokens.css"))?.[1];
    // The vignette under it is left out: it only makes the ground darker.
    expect(relativeLuminance(over(token("then-950"), Number(wash), "#ffffff"))).toBeLessThan(
      relativeLuminance(token("then-600")),
    );
    const grounds = read("./Backdrop.module.css");
    // As far as the middle of the menu, and past the top of the plate of the sign-in screens.
    expect(grounds).toMatch(/linear-gradient\(90deg, var\(--kc-wash\) calc\(50% - 1rem\)/);
    expect(grounds).toMatch(/var\(--kc-wash\) max\(12rem, calc\(18vh \+ 7rem\)\)/);
    expect(read("../screens/menu/MainMenuScreen.tsx")).toContain('<Backdrop ground="left" />');
    expect(read("../screens/auth/AuthLayout.tsx")).toContain('<Backdrop ground="top" />');
    expect(read("../app/UnreachableScreen.tsx")).toContain('<Backdrop ground="top" />');
  });
});

describe("text on the dark surfaces", () => {
  const SURFACES = [
    ["then-900", token("then-900")],
    ["then-800", token("then-800")],
    ["jade-900", token("jade-900")],
    ["jade-800", token("jade-800")],
    ["a row", ROW],
  ] as const;
  /** The ratio of each text colour on each surface, in the order above. */
  const TABLE: readonly (readonly [string, readonly number[]])[] = [
    ["egg-50", [16.7, 15.6, 13.0, 10.3, 17.7]],
    ["egg-200", [12.8, 11.9, 9.9, 7.8, 13.5]],
    ["egg-400", [7.8, 7.3, 6.1, 4.8, 8.3]],
    ["egg-600", [4.3, 4.1, 3.4, 2.7, 4.6]],
    ["gold-200", [15.4, 14.4, 12.0, 9.5, 16.4]],
    ["gold-400", [11.7, 10.9, 9.1, 7.2, 12.4]],
    ["gold-500", [8.2, 7.7, 6.4, 5.1, 8.8]],
    ["jade-300", [11.4, 10.6, 8.9, 7.0, 12.1]],
    ["son-300", [8.9, 8.3, 6.9, 5.5, 9.5]],
    ["bad", [6.7, 6.3, 5.2, 4.1, 7.2]],
    ["good", [10.2, 9.5, 7.9, 6.3, 10.8]],
  ];
  const cells = TABLE.flatMap(([text, ratios]) =>
    ratios.map((ratio, i) => [text, SURFACES[i]![0], SURFACES[i]![1], ratio] as const),
  );

  it.each(cells)("%s on %s", (text, _surface, hex, ratio) => {
    expect(Math.abs(contrastRatio(token(text), hex) / ratio - 1)).toBeLessThanOrEqual(0.04);
  });

  it("every text colour but the disabled one is readable on the plate, a row and a flat well", () => {
    for (const [text, , hex] of cells.filter(([t, s]) => t !== "egg-600" && s !== "jade-800"))
      expect(contrastRatio(token(text), hex), text).toBeGreaterThanOrEqual(4.5);
  });
});

describe("text on filled controls", () => {
  it("the primary button's large text is at least 3 wherever its letters lie on the gradient", () => {
    // A 19 px line in the middle of a 44 px button: its letters lie from 36 % to 64 % of the height,
    // and the gradient goes from son-400 at 0 through son-500 at 55 % to son-600 at 100 %.
    const top = over(token("son-500"), 0.36 / 0.55, token("son-400"));
    for (const face of [top, token("son-500"), token("son-600")])
      expect(contrastRatio(token("on-son"), face)).toBeGreaterThanOrEqual(3);
  });

  it("the other pairs are at least 4.5", () => {
    const pairs: [string, string][] = [
      ["on-ready", "jade-700"],
      ["gold-200", "then-700"],
      ["then-900", "egg-50"],
    ];
    for (const [text, face] of pairs)
      expect(contrastRatio(token(text), token(face)), text).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the action prompt", () => {
  it("keeps its text at 4.5 or more even over pure white", () => {
    const rule =
      /\.prompt\s*\{([^}]*)\}/.exec(read("../screens/hud/WorldLabels.module.css"))?.[1] ?? "";
    expect(rule).not.toMatch(/opacity|backdrop-filter/);
    expect(rule).toMatch(/background: var\(--kc-prompt-face\)/);
    // rgba(18, 12, 10, …) is then-950
    const share = Number(
      /--kc-prompt-face: rgba\(18, 12, 10, ([\d.]+)\)/.exec(read("./tokens.css"))?.[1],
    );
    const face = over(token("then-950"), share, "#ffffff");
    expect(contrastRatio(token("egg-50"), face)).toBeCloseTo(15.4, 1); // the figure in the stylesheet's comment
  });
});
