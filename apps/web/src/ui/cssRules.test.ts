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
