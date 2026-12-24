import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = import.meta.dirname;
/**
 * The only places a colour literal may live; the logo is a drawing and the order card a paper ticket,
 * with colours that are nobody else's.
 */
const ALLOWED = new Set([
  "ui/tokens.css",
  "ui/theme.ts",
  "ui/Logo.module.css",
  "ui/OrderCard.module.css",
]);
const COLOUR = /#[0-9a-fA-F]{3,8}\b/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    if (!/(\.tsx?|\.module\.css)$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
    return [path];
  });
}

describe("colours", () => {
  it("are written as hex literals only in tokens.css, theme.ts, the logo and the ticket", () => {
    const offenders = sources(ROOT)
      .map((path) => relative(ROOT, path).replaceAll("\\", "/"))
      .filter((rel) => !ALLOWED.has(rel))
      .flatMap((rel) =>
        readFileSync(join(ROOT, rel), "utf8")
          .split("\n")
          .flatMap((line, i) => (COLOUR.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : [])),
      );
    expect(offenders).toEqual([]);
  });

  it("are tokens too where a stylesheet needs a translucent one", () => {
    const files = ["ui/global.css", "ui/Panel.module.css", "screens/hud/WorldLabels.module.css"];
    for (const rel of files)
      expect(readFileSync(join(ROOT, rel), "utf8"), rel).not.toMatch(/rgba?\(/);
  });
});
