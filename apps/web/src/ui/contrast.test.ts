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

/**
 * The words that stand on no plate keep their contrast because the patch behind them is dark. This
 * proves two halves of it: that the whole part of the patch is dark enough for any picture, and that
 * the words are inside that part. It cannot see a page: where the words stand was measured in a
 * browser (both languages, 1024x576 to 2560x1080, the longest name of the menu) and is copied here,
 * so a screen that moves its words has to be measured again. The soft edges are not covered; no word
 * was in one.
 */
describe("the dark patch behind words that stand on no plate", () => {
  const sheet = read("./Backdrop.module.css");
  /** The part of an axis where the mask is whole, in rem from the point it is measured from. */
  function whole(name: string, axis: "across" | "down", from: string): [number, number] {
    const rule = new RegExp(`\\n\\.${name} \\{\\s*(--across[^}]*)\\}`).exec(sheet)?.[1] ?? "";
    const stops = new RegExp(`--${axis}:([^;]*);`).exec(rule)?.[1] ?? "";
    const at = [...stops.matchAll(/black calc\(([\w%]+) ([+-]) ([\d.]+)rem\)/g)].map((m) => {
      expect(m[1]).toBe(from);
      return Number(`${m[2]}${m[3]}`);
    });
    expect(at).toHaveLength(2);
    return at as [number, number];
  }

  it("is no lighter than then-600 where it is whole, over any picture", () => {
    const wash = /--kc-wash:\s*rgba\(18, 12, 10, ([\d.]+)\)/.exec(read("./tokens.css"))?.[1];
    // Over pure white; the vignette under it is left out, it only makes the ground darker.
    expect(relativeLuminance(over(token("then-950"), Number(wash), "#ffffff"))).toBeLessThan(
      relativeLuminance(token("then-600")),
    );
    expect(sheet).toMatch(/\.top,\s*\.left \{\s*background: var\(--kc-wash\);/);
  });

  it.each([
    // The logo and the greeting of the sign-in screens, from the middle and from 18vh.
    ["top", "18vh", [-11.8, 11.8], [-2.72, 4]],
    // The menu from the logo to Log out, from the middle of the window.
    ["left", "50%", [-26, -2.1], [-15, 15.7]],
  ] as const)("is whole behind the words of the %s ground", (name, from, across, down) => {
    const x = whole(name, "across", "50%");
    const y = whole(name, "down", from);
    expect(x[0]).toBeLessThanOrEqual(across[0]);
    expect(x[1]).toBeGreaterThanOrEqual(across[1]);
    expect(y[0]).toBeLessThanOrEqual(down[0]);
    expect(y[1]).toBeGreaterThanOrEqual(down[1]);
  });

  it("is on the screen with such words", () => {
    expect(read("../app/UnreachableScreen.tsx")).toContain('<Backdrop ground="top" />');
  });
});

/**
 * The sign-in screens and the main menu stand on the title picture, which is sharp and light. Two of
 * their texts stand on no plate. The lightest point behind each was measured in a browser (both
 * languages, 640x360 to 3440x1440) through the scrims and the texts' own shadows, and is copied
 * here: a new title picture, scrim or place for these words has to be measured again.
 */
describe("the words on the title picture", () => {
  it.each([
    ["the line under the logo", "gold-200", 0.125],
    ["Log out", "son-300", 0.061],
  ])("%s keeps 4.5 to 1 at the lightest point behind it", (_, colour, lightest) => {
    const words = relativeLuminance(token(colour));
    expect((words + 0.05) / (lightest + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it("have the scrims and the shadows they were measured with", () => {
    const flat = (rel: string) => read(rel).replace(/\s+/g, " ");
    expect(flat("./TitleArt.module.css")).toContain(
      "linear-gradient( 270deg, rgba(10, 9, 22, 0.86), rgba(10, 9, 22, 0.7) 30%, rgba(10, 9, 22, 0) 56% )",
    );
    expect(flat("./TitleArt.module.css")).toContain(
      "rgba(10, 9, 22, 0) 74%, rgba(10, 9, 22, 0.6) )",
    );
    const shadow =
      /\.(tagline|page \.logout) \{[^}]*0 0 0\.5rem rgba\(10, 9, 22, 0\.9\), 0 0 0\.75rem rgba\(10, 9, 22, 0\.8\)/;
    expect(flat("../screens/auth/AuthLayout.module.css")).toMatch(shadow);
    expect(flat("../screens/menu/MainMenuScreen.module.css")).toMatch(shadow);
  });

  it("are the only ones: these screens show the picture and no other backdrop", () => {
    for (const rel of ["../screens/menu/MainMenuScreen.tsx", "../screens/auth/AuthLayout.tsx"]) {
      expect(read(rel), rel).toContain("<TitleArt />");
      expect(read(rel), rel).not.toContain("Backdrop");
    }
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
