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
// The gallery is a development tool outside the game's runtime path, with its own lifecycle: it is exempt from the
// material rule only (deviation from track-renderer.md line 67, accepted in Milestone 4 by the orchestrator).
const GALLERY = "src/gallery/";
const library = sources.filter(([path]) => !path.startsWith(GALLERY));

/**
 * `text` with comments removed, line structure kept. It skips string and template literals, so a `//` inside one (a
 * URL) does not swallow the rest of its line.
 */
function withoutComments(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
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

  // A new theme keeps its colours in its own folder, so that its look is built without touching shared files.
  const PALETTES =
    /^src\/environments\/(busy-street|sky-balloons|starter-kitchen|volcano-rim)\/palette\.ts$/;

  it("has no colour literal outside src/style and a theme's palette.ts", () => {
    const colour = /0x[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{6}\b/;
    expect(
      offenders(
        sources,
        (path, code) => !path.startsWith("src/style/") && !PALETTES.test(path) && colour.test(code),
      ),
    ).toEqual([]);
  });

  it("makes a material only in materials.ts or inside a materials.custom( callback (src/gallery/ exempt, see above)", () => {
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

  it("keeps the gallery out of the game-facing index", () => {
    const index = files["../index.ts"] ?? "";
    expect(index.length).toBeGreaterThan(0);
    expect(/gallery/i.test(withoutComments(index))).toBe(false);
    expect(offenders(library, (_p, code) => /["'][^"']*\/gallery\/[^"']*["']/.test(code))).toEqual(
      [],
    );
  });

  it("loads no textures, images or models", () => {
    const rule =
      /\b(?:TextureLoader|GLTFLoader|FBXLoader|OBJLoader|ImageLoader|FileLoader|ImageBitmapLoader)\b|new\s+(?:Canvas|Data|Compressed|Video|Data3D|DataArray)?Texture\s*\(|from\s+["'][^"']+\.(?:png|jpe?g|gif|webp|svg|glb|gltf|obj|fbx|ktx2?|hdr|exr)(?:\?[^"']*)?["']/;
    // The one exemption: the water's shore distance field (Task 17), checked on its own below.
    const exempt = "src/environments/floating-restaurant/shore-field.ts";
    expect(offenders(sources, (path, code) => path !== exempt && rule.test(code))).toEqual([]);
  });

  it("allows one texture: the water's shore distance field, a DataTexture computed on the CPU", () => {
    // track-renderer.md line 65: "The only texture is a DataTexture the water shader computes on the CPU". This file
    // may make exactly that DataTexture; it still loads nothing, and no other texture kind is allowed in it.
    const SHORE_FIELD = "src/environments/floating-restaurant/shore-field.ts";
    const text = sources.find(([path]) => path === SHORE_FIELD)?.[1];
    expect(text, SHORE_FIELD).toBeDefined();
    const code = withoutComments(text ?? "");
    expect(code.match(/new\s+\w*Texture\s*\(/g)).toEqual(["new DataTexture("]);
    expect(/Loader\b|from\s+["'][^"']+\.(?:png|jpe?g|gif|webp|svg|hdr|exr)/.test(code)).toBe(false);
  });
});
