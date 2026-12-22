import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const sheet = readFileSync(join(import.meta.dirname, "OptionList.module.css"), "utf8");

it("gives keyboard focus its own outline, on selected and unselected cards alike", () => {
  expect(sheet).toMatch(
    /\.option:focus-visible\s*\{[^}]*outline:\s*max\(2px, 0\.125rem\) solid var\(--kc-gold-200\)[^}]*outline-offset:\s*0\.1875rem/,
  );
  // The selected card keeps its gold glow while focused, so the two can be told apart.
  expect(sheet).toMatch(
    /\.option\[data-selected="true"\]:focus-visible\s*\{[^}]*box-shadow:\s*var\(--kc-glow-selected\)/,
  );
});
