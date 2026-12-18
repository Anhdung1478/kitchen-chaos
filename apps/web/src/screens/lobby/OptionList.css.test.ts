import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const sheet = readFileSync(join(import.meta.dirname, "OptionList.module.css"), "utf8");

it("gives keyboard focus its own outline, on selected and unselected cards alike", () => {
  expect(sheet).toMatch(
    /\.option:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--kc-blueberry-600\)[^}]*outline-offset:\s*4px/,
  );
  // The selected card keeps its yellow ring while focused, so the two can be told apart.
  expect(sheet).toMatch(
    /\.option\[data-selected="true"\]:focus-visible\s*\{[^}]*box-shadow:\s*0 0 0 4px var\(--kc-yolk-400\)/,
  );
});
