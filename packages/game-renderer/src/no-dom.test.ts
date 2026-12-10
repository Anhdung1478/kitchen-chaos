import { describe, expect, it } from "vitest";

const FORBIDDEN = [
  "window",
  "document",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "navigator",
  "location",
  "localStorage",
];
const FORBIDDEN_PATTERN = new RegExp(String.raw`(?<![\w$.])(?:${FORBIDDEN.join("|")})(?![\w$])`);

/** The code of `source` with comments and the text of string and template literals blanked out. */
function codeOnly(source: string): string {
  let out = "";
  let i = 0;
  // Template literals nest through `${`: each open one remembers whether we are inside its text or its expression.
  const templates: number[] = [];
  let braceDepth = 0;
  const inTemplateText = (): boolean =>
    templates.length > 0 && templates[templates.length - 1] === braceDepth;
  while (i < source.length) {
    const c = source[i] ?? "";
    const next = source[i + 1] ?? "";
    if (inTemplateText()) {
      if (c === "\\") i += 2;
      else if (c === "`") {
        templates.pop();
        i += 1;
      } else if (c === "$" && next === "{") {
        braceDepth += 1;
        i += 2;
      } else i += 1;
      out += " ";
      continue;
    }
    if (c === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
      out += " ";
    } else if (c === '"' || c === "'") {
      i += 1;
      while (i < source.length && source[i] !== c && source[i] !== "\n")
        i += source[i] === "\\" ? 2 : 1;
      i += 1;
      out += '""';
    } else if (c === "`") {
      templates.push(braceDepth);
      i += 1;
    } else {
      if (c === "{") braceDepth += 1;
      if (c === "}") {
        braceDepth -= 1;
        if (templates.length > 0 && templates[templates.length - 1] === braceDepth) {
          i += 1;
          out += " ";
          continue;
        }
      }
      out += c;
      i += 1;
    }
  }
  return out;
}

describe("codeOnly", () => {
  it("ignores comments and literals but keeps code", () => {
    expect(FORBIDDEN_PATTERN.test(codeOnly('const a = "serving-window";'))).toBe(false);
    expect(FORBIDDEN_PATTERN.test(codeOnly("// document.body\nconst a = 1;"))).toBe(false);
    expect(FORBIDDEN_PATTERN.test(codeOnly("/* window */ const a = 1;"))).toBe(false);
    expect(FORBIDDEN_PATTERN.test(codeOnly("const a = `the window ${1 + 1} here`;"))).toBe(false);
    expect(FORBIDDEN_PATTERN.test(codeOnly("const a = foo.window;"))).toBe(false);
    expect(FORBIDDEN_PATTERN.test(codeOnly("const windowSize = 1;"))).toBe(false);
    expect(FORBIDDEN_PATTERN.test(codeOnly("document.createElement('div');"))).toBe(true);
    expect(FORBIDDEN_PATTERN.test(codeOnly("const a = `${window.innerWidth}`;"))).toBe(true);
    expect(FORBIDDEN_PATTERN.test(codeOnly("requestAnimationFrame(f);"))).toBe(true);
    expect(FORBIDDEN_PATTERN.test(codeOnly("x = typeof localStorage;"))).toBe(true);
  });
});

describe("the library has no DOM", () => {
  const files = import.meta.glob("./**/*.ts", { query: "?raw", import: "default", eager: true });
  const sources = Object.entries(files).filter(
    ([path]) => !path.endsWith(".test.ts") && !path.startsWith("./gallery/"),
  );

  it("scans the library sources", () => {
    expect(sources.map(([path]) => path)).toContain("./kit.ts");
    expect(sources.some(([path]) => path.startsWith("./gallery/"))).toBe(false);
  });

  it("uses no window, document, animation frame, navigator, location or localStorage outside src/gallery", () => {
    const offenders = sources
      .filter(([, text]) => FORBIDDEN_PATTERN.test(codeOnly(text)))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it("keeps the gallery out of the public entry", () => {
    const index = files["./index.ts"];
    expect(typeof index).toBe("string");
    const code = String(index);
    expect(/\bgallery\b/.test(codeOnly(code))).toBe(false);
    expect(/(?:from|import)\s*\(?\s*["'][^"']*gallery/.test(code)).toBe(false);
  });
});
