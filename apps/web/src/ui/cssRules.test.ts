import { readFileSync } from "node:fs";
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
    expect(css("Toggle.module.css")).toMatch(/\.on \.knob\s*\{\s*transform: translateX\(24px\)/);
  });

  it("removes the Tabs active-tab lift under reduced motion but keeps the state visible", () => {
    const source = css("Tabs.module.css");
    const blocks = reducedMotionBlocks(source).join("\n");
    expect(blocks).toMatch(/\.active\s*\{[^}]*transform:\s*none/);
    // The active tab is still told apart by its fill, colour and edge.
    expect(source).toMatch(/\.active\s*\{[^}]*background:[^}]*box-shadow:/);
    expect(blocks).not.toMatch(/background|box-shadow/);
  });
});

describe("global.css", () => {
  it("no longer carries the foundation .app and .status rules", () => {
    const source = css("global.css");
    expect(source).not.toMatch(/^\.app[\s{-]/m);
    expect(source).not.toMatch(/^\.status[\s{-]/m);
  });

  it("gives no focus ring to a heading that is only focused by script", () => {
    expect(css("global.css")).toMatch(
      /h1\[tabindex="-1"\]:focus-visible\s*\{[^}]*box-shadow:\s*none/,
    );
  });
});

describe("screen headers do not float over the content", () => {
  it("keeps the main menu bar, its Log out button and the auth language switch in the flow", () => {
    const read = (rel: string) => readFileSync(resolve(import.meta.dirname, "..", rel), "utf8");
    expect(read("screens/menu/MainMenuScreen.module.css")).not.toMatch(/position:\s*absolute/);
    expect(read("screens/auth/AuthLayout.module.css")).not.toMatch(/position:\s*absolute/);
  });
});
