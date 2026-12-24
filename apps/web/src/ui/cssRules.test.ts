import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = (name: string) => readFileSync(join(import.meta.dirname, name), "utf8");

/** The text of every `@media (prefers-reduced-motion: reduce)` block in a stylesheet. */
function reducedMotionBlocks(source: string): string[] {
  const blocks: string[] = [];
  const re = /@media \(prefers-reduced-motion: reduce\)\s*\{/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    let depth = 1;
    let i = re.lastIndex;
    while (depth > 0 && i < source.length) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") depth--;
      i++;
    }
    blocks.push(source.slice(re.lastIndex, i - 1));
  }
  return blocks;
}

describe("reduced motion in component styles", () => {
  it("keeps the layout-bearing transforms of Panel, Slider and Toggle", () => {
    for (const file of ["Panel.module.css", "Slider.module.css", "Toggle.module.css"]) {
      for (const block of reducedMotionBlocks(css(file))) {
        expect(block, file).not.toMatch(/transform/);
      }
    }
    // The toggle thumb's position is a transform; only its transition may go (the global rule).
    expect(css("Toggle.module.css")).toMatch(
      /\.on \.knob\s*\{\s*transform: translateX\(calc\(1\.25rem - 2px\)\)/,
    );
  });

  it("tells the selected tab by its own highlight, which is no motion and stays", () => {
    const source = css("Tabs.module.css");
    expect(source).toMatch(/\.highlight\s*\{[^}]*background:[^}]*border:/);
    expect(source).not.toMatch(/transform/);
    expect(reducedMotionBlocks(source)).toEqual([]);
  });
});

/**
 * The names a stylesheet's animations use that it does not define. CSS Modules gives the keyframes of
 * each file, and the names in its `animation` lines, a name of their own: one from another file
 * (global.css too) is never found, and the animation silently does not play.
 */
function missingKeyframes(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const defined = new Set([...text.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]));
  const words =
    /^(none|initial|inherit|unset|revert|infinite|normal|reverse|alternate|alternate-reverse|forwards|backwards|both|running|paused|linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|important)$/;
  const missing: string[] = [];
  for (const [, value] of text.matchAll(/(?<![\w-])animation(?:-name)?:\s*([^;}]+)/g)) {
    // Inside out, so that calc(var(--a) * var(--b)) goes as a whole.
    let left = value as string;
    for (let before = ""; before !== left;) {
      before = left;
      left = left.replace(/[\w-]*\([^()]*\)/g, " ");
    }
    for (const word of left.split(/[\s,!]+/))
      if (/^-?[a-z_]/i.test(word) && !words.test(word) && !defined.has(word)) missing.push(word);
  }
  return missing;
}

describe("keyframes", () => {
  const src = resolve(import.meta.dirname, "..");
  const sheets = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((name) =>
    name.endsWith(".css"),
  );

  it("sees a name from another file, and only that", () => {
    const own = "@keyframes a { to { opacity: 0; } }";
    expect(missingKeyframes(`${own} .x { animation: a 1s calc(var(--d) * 2) both; }`)).toEqual([]);
    expect(missingKeyframes(`${own} .x { animation: a 1s, kc-b 2s ease-in infinite; }`)).toEqual([
      "kc-b",
    ]);
  });

  it.each(sheets)("%s defines every keyframe it plays", (name) => {
    expect(missingKeyframes(readFileSync(join(src, name), "utf8"))).toEqual([]);
  });
});

describe("the look of the shared components", () => {
  const sheets = readdirSync(import.meta.dirname).filter(
    // The order card has numbers of its own (hudLayout.ts).
    (name) => name.endsWith(".css") && name !== "OrderCard.module.css",
  );

  it.each(sheets)("%s has no blur, no pill and no hard drop edge", (name) => {
    const source = css(name).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(source).not.toMatch(/backdrop-filter|blur\(/);
    for (const [, value] of source.matchAll(/border-radius:\s*([^;]+);/g)) {
      expect(value).not.toMatch(/\b(9{3}|[1-9]\d)px/);
      for (const [, rem] of (value as string).matchAll(/([\d.]+)rem/g))
        expect(Number(rem)).toBeLessThanOrEqual(0.5);
    }
    // A keycap is a key: the one small hard edge that stays.
    if (name !== "KeyCap.module.css") expect(source).not.toMatch(/\b0 [\d.]+(px|rem) 0 var/);
  });
});

describe("global.css", () => {
  it("no longer carries the foundation .app and .status rules", () => {
    const source = css("global.css");
    expect(source).not.toMatch(/^\.app[\s{-]/m);
    expect(source).not.toMatch(/^\.status[\s{-]/m);
  });

  it("draws one focus outline on everything, over any outline of a component's own", () => {
    expect(css("global.css")).toMatch(
      /\n:focus-visible\s*\{\s*outline: max\(2px, 0\.125rem\) solid var\(--kc-gold-200\) !important;\s*outline-offset: 0\.1875rem;\s*\}/,
    );
  });

  it("gives no focus ring to a heading that is only focused by script", () => {
    expect(css("global.css")).toMatch(
      /h1\[tabindex="-1"\]:focus-visible,\s*\[role="dialog"\]:focus-visible\s*\{\s*outline:\s*none !important/,
    );
  });

  it("capitals do not depend on the language", () => {
    expect(css("global.css")).toMatch(/\n\.kc-upper\s*\{\s*text-transform:\s*uppercase/);
  });
});

describe("screen headers do not float over the content", () => {
  it("keeps the main menu bar, its Log out button and the auth language switch in the flow", () => {
    const read = (rel: string) => readFileSync(resolve(import.meta.dirname, "..", rel), "utf8");
    expect(read("screens/menu/MainMenuScreen.module.css")).not.toMatch(/position:\s*absolute/);
    expect(read("screens/auth/AuthLayout.module.css")).not.toMatch(/position:\s*absolute/);
  });
});

/**
 * Chromium compiles a shader for each way it has to draw a gradient through rounded corners (at
 * another place or size it may need another one), and the whole window stands still meanwhile: 0.2 to
 * 0.45 s, seen with the first order card, with a later one and with the volcano's warning. A flat
 * colour needs none. So what comes up by itself during play has no gradient but those allowed here.
 * The corners may be those of a box around it that clips it, as with the time bar in its track, which
 * a rule does not tell: so every gradient counts, and the ones without such corners are allowed.
 *
 * Not looked at: dialogs, buttons, tabs and key caps. They come up when the player opens them, or with
 * the connection lost, and keep their gradients.
 */
describe("what comes up by itself during a match", () => {
  const ALLOWED = [
    // No rounded corners, theirs or around them.
    "CountdownOverlay.module.css .root::before background",
    "Hud.module.css .root::before background",
    "Hud.module.css .root::after background",
    "Hud.module.css .flash background",
    // Rounded: the picture wells of the order cards. No freeze came from them in the matches measured
    // after the time bar was made flat (4-5 and 6-5, new browser profiles, windows of four sizes).
    "ComponentCells.module.css .picture background",
    // No rounded corners: the paper's shade lies between the card's rounded ends.
    "OrderCard.module.css .paper background",
  ];

  const plain = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");
  const declarations = (source: string) =>
    [...plain(source).matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
      [...(body ?? "").matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map(([, property, value]) => ({
        selector: (selector ?? "").trim(),
        property: property ?? "",
        value: value ?? "",
      })),
    );
  /** The tokens that are gradients, by themselves or through another token. */
  const tokens = declarations(css("tokens.css"));
  const gradients = new Set<string>();
  const isGradient = (value: string) =>
    value.includes("gradient(") ||
    [...value.matchAll(/var\((--[\w-]+)/g)].some(([, name]) => gradients.has(name ?? ""));
  for (let before = -1; before !== gradients.size;) {
    before = gradients.size;
    for (const { property, value } of tokens) if (isGradient(value)) gradients.add(property);
  }

  const hud = "../screens/hud";
  const sheets = [
    ...readdirSync(join(import.meta.dirname, hud))
      .filter((name) => name.endsWith(".module.css"))
      .map((name) => `${hud}/${name}`),
    "OrderCard.module.css",
    "ComponentCells.module.css",
    "ModelIcon.module.css",
    "SheetImage.module.css",
    "stepIcons.module.css",
    "ProgressRing.module.css",
    "Badge.module.css",
    "Toast.module.css",
  ];

  it("has no gradient but the allowed ones", () => {
    const found = sheets.flatMap((sheet) =>
      declarations(css(sheet))
        .filter(({ value }) => isGradient(value))
        .map(({ selector, property }) => `${sheet.split("/").at(-1)} ${selector} ${property}`),
    );
    // Equal, not only within: a line that is gone leaves the list too.
    expect(found.sort()).toEqual([...ALLOWED].sort());
  });

  it("keeps the shade of the order ticket's paper clear of the card's rounded corners", () => {
    const card = css("OrderCard.module.css");
    const paper = declarations(card).filter((d) => d.selector === ".paper");
    expect(paper.find((d) => d.property === "inset")?.value).toBe("6px 0");
    expect(paper.some((d) => d.property === "border-radius")).toBe(false);
    // 6 px is more than the card's inner corner: its radius less its border.
    const rule = /\.card\s*\{[^}]*\}/.exec(plain(card))?.[0] ?? "";
    const radius = Number(/border-radius:\s*([\d.]+)px/.exec(rule)?.[1]);
    const border = Number(/border:\s*([\d.]+)px/.exec(rule)?.[1]);
    expect(radius - border).toBeGreaterThan(0);
    expect(radius - border).toBeLessThan(6);
  });

  it("stands on flat plates (the HUD's panels, whose sheet holds the dialogs' too)", () => {
    const plate = declarations(css("Panel.module.css")).filter((d) => d.selector === ".hud");
    expect(plate.length).toBeGreaterThan(0);
    expect(plate.filter(({ value }) => isGradient(value))).toEqual([]);
  });
});
