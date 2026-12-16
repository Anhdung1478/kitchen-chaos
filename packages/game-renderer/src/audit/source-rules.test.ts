import { describe, expect, it } from "vitest";

// The audit's own folder is listed apart: a glob that climbs out of it does not return its own files.
const files = {
  ...import.meta.glob("../**/*.ts", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }),
};
const sources = [
  ...new Map(
    Object.entries(files).map(([path, text]) => [
      path.replace(/^\.\.\//, "src/").replace(/^\.\//, "src/audit/"),
      text,
    ]),
  ),
].filter(([path]) => !path.endsWith(".test.ts"));
const library = sources.filter(([path]) => !path.startsWith("src/gallery/"));

/** `text` with comments removed, line structure kept. */
function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/.*$/gm, "");
}

const offenders = (
  list: readonly (readonly [string, string])[],
  test: (path: string, code: string) => boolean,
): string[] =>
  list.filter(([path, text]) => test(path, withoutComments(text))).map(([path]) => path);

describe("source rules", () => {
  it("scans the package, the audit included", () => {
    expect(sources.map(([p]) => p)).toEqual(
      expect.arrayContaining(["src/kit.ts", "src/materials.ts", "src/audit/helpers.ts"]),
    );
    expect(sources.length).toBeGreaterThan(100);
  });

  it("has no colour literal outside src/style", () => {
    const colour = /0x[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{6}\b/;
    expect(
      offenders(sources, (path, code) => !path.startsWith("src/style/") && colour.test(code)),
    ).toEqual([]);
  });

  it("makes a material only in materials.ts or inside a materials.custom( callback (the gallery, a dev tool, aside)", () => {
    const make =
      /new (MeshStandardMaterial|MeshBasicMaterial|MeshPhongMaterial|MeshLambertMaterial|ShaderMaterial|PointsMaterial)\(/;
    const bad: string[] = [];
    for (const [path, text] of library) {
      if (path === "src/materials.ts") continue;
      const lines = withoutComments(text).split("\n");
      lines.forEach((line, i) => {
        if (!make.test(line)) return;
        const near = lines.slice(Math.max(0, i - 3), i + 1).join("\n");
        if (!/\bcustom\(/.test(near)) bad.push(`${path}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });

  it("uses no Math.random", () => {
    expect(offenders(sources, (_p, code) => /Math\s*\.\s*random/.test(code))).toEqual([]);
  });

  it("uses no Date.now or performance.now in the library", () => {
    expect(
      offenders(library, (_p, code) =>
        /\bDate\s*\.\s*now\b|\bperformance\s*\.\s*now\b|new Date\(/.test(code),
      ),
    ).toEqual([]);
  });

  it("imports no game-core, react or react-three", () => {
    const forbidden =
      /(?:from|import)\s*\(?\s*["'](?:@kc\/game-core|react|react\/[^"']*|react-dom[^"']*|@react-three\/[^"']*)["']/;
    expect(offenders(sources, (_p, code) => forbidden.test(code))).toEqual([]);
  });

  it("imports @kc/game-content only from test files", () => {
    expect(offenders(sources, (_p, code) => /["']@kc\/game-content/.test(code))).toEqual([]);
  });

  it("uses no any", () => {
    expect(offenders(sources, (_p, code) => /:\s*any\b|\bas any\b|<any>/.test(code))).toEqual([]);
  });
});
