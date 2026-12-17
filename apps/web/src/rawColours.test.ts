import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = import.meta.dirname;
/** The only places a colour literal may live. */
const ALLOWED = new Set(["ui/tokens.css", "ui/theme.ts"]);
/**
 * Literals still in files owned by the scene track (outside the UI polish task's reach): the
 * scene owner moves them to the renderer's rig or theme.ts, then deletes this list.
 */
const PENDING_SCENE_FILES = new Set(["scene/blockout.ts", "scene/chefObject.ts"]);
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
  it("are written as hex literals only in tokens.css and theme.ts", () => {
    const offenders = sources(ROOT)
      .map((path) => relative(ROOT, path).replaceAll("\\", "/"))
      .filter((rel) => !ALLOWED.has(rel) && !PENDING_SCENE_FILES.has(rel))
      .flatMap((rel) =>
        readFileSync(join(ROOT, rel), "utf8")
          .split("\n")
          .flatMap((line, i) => (COLOUR.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : [])),
      );
    expect(offenders).toEqual([]);
  });
});
