// The standing purity guard: every non-test source file of the package stays a pure, deterministic
// simulation (core-context rules, contracts §3.1). It replaces Task 1's content-import test and
// reuses its checker (hasRuntimeContentImport, now built on importsOf below).
import { describe, expect, it } from "vitest";

declare global {
  interface ImportMeta {
    glob(
      pattern: string,
      options: { query: "?raw"; import: "default"; eager: true },
    ): Record<string, string>;
  }
}

// ---- reading source -----------------------------------------------------------------------------

/** Characters after which a `/` starts a regular expression literal rather than a division. */
const BEFORE_REGEX = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
/** Keywords after which a `/` starts a regular expression literal (checked on the code just before it). */
const KEYWORD_BEFORE_REGEX =
  /(?:^|[^\w$.])(?:return|typeof|case|in|of|void|delete|throw|yield|await|else|do)\s*$/;

/**
 * The source with every comment blanked out (newlines kept, so line numbers stay right). Strings,
 * template literals and regular expression literals are kept as they are and never mistaken for
 * comments. The pattern rules below read code, not prose: a comment may say "the station can process."
 */
function stripComments(src: string): string {
  let out = "";
  let prev = ""; // last non-blank code character
  let i = 0;
  const copyQuoted = (close: string, stopAtClass: boolean): void => {
    out += src[i];
    i += 1;
    let inClass = false;
    while (i < src.length) {
      const c = src[i] ?? "";
      out += c;
      i += 1;
      if (c === "\\") {
        out += src[i] ?? "";
        i += 1;
      } else if (stopAtClass && c === "[") inClass = true;
      else if (stopAtClass && c === "]") inClass = false;
      else if (c === close && !inClass) return;
      else if (c === "\n" && close !== "`") return; // unterminated: stop at the line end
    }
  };
  while (i < src.length) {
    const c = src[i] ?? "";
    const d = src[i + 1] ?? "";
    if (c === "/" && d === "/") {
      while (i < src.length && src[i] !== "\n") {
        out += " ";
        i += 1;
      }
    } else if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (; i < stop; i++) out += src[i] === "\n" ? "\n" : " ";
    } else if (c === '"' || c === "'" || c === "`") {
      copyQuoted(c, false);
      prev = c;
    } else if (
      c === "/" &&
      (prev === "" || BEFORE_REGEX.has(prev) || KEYWORD_BEFORE_REGEX.test(out.slice(-16)))
    ) {
      copyQuoted("/", true);
      prev = "/";
    } else {
      out += c;
      i += 1;
      if (c.trim() !== "") prev = c;
    }
  }
  return out;
}

interface ImportRef {
  spec: string | null; // null: a dynamic import whose specifier is not a string literal
  typeOnly: boolean;
  dynamic: boolean;
  index: number;
}

const QUOTED = String.raw`(["'])([^"'\n]+)\2`;
const FROM_STATEMENT = new RegExp(
  String.raw`(?:^|[\n;])\s*(?:import|export)\s+([^;]*?)\bfrom\s*${QUOTED}`,
  "g",
);
const SIDE_EFFECT = /(?:^|[\n;])\s*import\s*(["'])([^"'\n]+)\1/g;
const DYNAMIC = /\bimport\s*\(([^)]*)\)/g;

/**
 * Every import and re-export of `code` (comments already stripped). A clause is type-only when it
 * starts with `type` (`import type {…}`, `export type {…}`); under verbatimModuleSyntax
 * `import { type A }` survives compilation as a side-effect import, so it counts as a run-time one.
 */
function importsOf(code: string): ImportRef[] {
  const refs: ImportRef[] = [];
  for (const m of code.matchAll(FROM_STATEMENT)) {
    const clause = (m[1] ?? "").trimStart();
    const typeOnly = /^type[\s{*]/.test(clause);
    refs.push({ spec: m[3] ?? "", typeOnly, dynamic: false, index: m.index + m[0].length });
  }
  for (const m of code.matchAll(SIDE_EFFECT)) {
    refs.push({ spec: m[2] ?? "", typeOnly: false, dynamic: false, index: m.index + m[0].length });
  }
  for (const m of code.matchAll(DYNAMIC)) {
    const literal = /^\s*(["'`])([^"'`$]+)\1\s*$/.exec(m[1] ?? "");
    refs.push({ spec: literal?.[2] ?? null, typeOnly: false, dynamic: true, index: m.index });
  }
  return refs;
}

/**
 * The stripper's own guarantees, checked on every file: the text keeps its length (so indices and
 * lines map back to the source), and a line that starts with `import` is never blanked (a string
 * or regex literal mis-read as a comment opener would hide real imports from the rules). A
 * commented-out import inside a block comment is reported too: delete dead imports instead.
 */
function stripperSelfCheck(source: string, code: string): { index: number; detail: string }[] {
  if (code.length !== source.length) {
    return [{ index: 0, detail: `length ${code.length} instead of ${source.length}` }];
  }
  const problems: { index: number; detail: string }[] = [];
  let index = 0;
  const codeLines = code.split("\n");
  source.split("\n").forEach((line, n) => {
    if (/^\s*import\b/.test(line) && !/^\s*import\b/.test(codeLines[n] ?? "")) {
      problems.push({ index, detail: `blanked: ${line.trim()}` });
    }
    index += line.length + 1;
  });
  return problems;
}

/** Task 1's checker: true if the source imports or re-exports @kc/game-content at run time. */
function hasRuntimeContentImport(source: string): boolean {
  return importsOf(stripComments(source)).some((r) => r.spec === "@kc/game-content" && !r.typeOnly);
}

// ---- the rules ----------------------------------------------------------------------------------

/** Banned tokens in code (exact brief patterns, plus the other timers and globalThis). */
const PATTERN_RULES: readonly { rule: string; re: RegExp }[] = [
  { rule: "Math.random", re: /Math\.random/g },
  { rule: "Date", re: /\bDate\b/g },
  { rule: "performance", re: /\bperformance\./g },
  {
    rule: "timers",
    re: /\b(?:setTimeout|setInterval|setImmediate|queueMicrotask|requestAnimationFrame)\(/g,
  },
  { rule: "process", re: /\bprocess\./g },
  { rule: "crypto", re: /\bcrypto\./g },
  { rule: "require", re: /\brequire\(/g },
  { rule: "globalThis", re: /\bglobalThis\b/g },
  { rule: "import.meta.glob", re: /\bimport\.meta\.glob\b/g },
  { rule: "console", re: /\bconsole\./g },
  {
    // Web and locale-dependent globals: read as identifiers, not as properties (x.window) or
    // inside a kebab-case string ("serving-window").
    rule: "web or locale global",
    re: /(?<![-.\w$])(?:window|document|navigator|localStorage|sessionStorage|fetch|XMLHttpRequest|WebSocket|structuredClone|Intl)\b/g,
  },
  { rule: "web or locale global", re: /\.localeCompare\(/g },
  { rule: "web or locale global", re: /\.toLocale\w*\(/g },
];

/** A top-level `let` or `var` (prettier puts top-level statements at column 0). */
const MODULE_STATE_RE = /^(?:export\s+)?(?:let|var)\s+([\w$]+)/gm;

/**
 * The only module-level mutable state: the content adapter's installed source and its lazily built
 * default (contracts §3.1, Task 1). Pinned by file and variable name.
 */
const MODULE_STATE_ALLOWED: readonly { file: string; name: string }[] = [
  { file: "./content/index.ts", name: "installed" },
  { file: "./content/index.ts", name: "defaultSource" },
];

/**
 * Maths whose results can differ between engines (core-context: no trigonometric, exponential or
 * logarithm functions, no Math.hypot). Math.random has its own rule.
 */
const FORBIDDEN_MATH = [
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "sinh",
  "cosh",
  "tanh",
  "asinh",
  "acosh",
  "atanh",
  "exp",
  "expm1",
  "log",
  "log1p",
  "log2",
  "log10",
  "pow",
  "cbrt",
  "hypot",
] as const;
const FORBIDDEN_MATH_RE = new RegExp(String.raw`\bMath\.(${FORBIDDEN_MATH.join("|")})\b`, "g");

/** The only sites where the contract names a forbidden function: quantizeFacing's atan2 (§3.4). */
const MATH_ALLOWED: readonly { file: string; fn: (typeof FORBIDDEN_MATH)[number] }[] = [
  { file: "./physics/facing.ts", fn: "atan2" },
];

/** Modules below match/ and snapshot/: they may import those only as types. */
const LEAF_MODULES = new Set([
  "rng",
  "level",
  "physics",
  "difficulty",
  "scoring",
  "recipes",
  "items",
  "processing",
  "orders",
  "interaction",
  "environment",
]);

const CONTENT_ADAPTER = "./content/index.ts";

/** `spec` relative to the file `path` ("./dir/file.ts", relative to src): "./x/y" or "../…" if it leaves src. */
function resolve(path: string, spec: string): string {
  const parts = path.split("/").slice(1, -1); // directories under src
  for (const seg of spec.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") {
      if (parts.length === 0) return `../${spec}`;
      parts.pop();
    } else parts.push(seg);
  }
  return `./${parts.join("/")}`;
}

/** Top folder under src of a "./x/…" path, or "" for a file directly in src. */
function topFolder(path: string): string {
  const parts = path.split("/");
  return parts.length > 2 ? (parts[1] ?? "") : "";
}

function lineOf(code: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < code.length; i++) if (code[i] === "\n") line += 1;
  return line;
}

/** The rule an import breaks, or null. */
function importViolation(path: string, ref: ImportRef): { rule: string; detail: string } | null {
  const kind = ref.dynamic ? "dynamic import" : "import";
  const rule = (name: string, detail: string) => ({ rule: `${kind}: ${name}`, detail });
  const { spec } = ref;
  if (spec === null) return rule("specifier", "a specifier that is not a string literal");
  const inTesting = topFolder(path) === "testing";
  if (spec.startsWith("./") || spec.startsWith("../")) {
    const target = resolve(path, spec);
    if (target.startsWith("../")) return rule("outside src", `"${spec}" leaves src`);
    if (!inTesting && topFolder(`${target}/x`) === "testing") {
      return rule("testing", `"${spec}" is test support`);
    }
    const into = topFolder(`${target}/x`);
    if (LEAF_MODULES.has(topFolder(path)) && (into === "match" || into === "snapshot")) {
      if (!ref.typeOnly)
        return rule("match or snapshot", `"${spec}" at run time from a leaf module`);
    }
    return null;
  }
  if (spec === "@kc/shared") return null;
  if (spec === "@kc/game-content") {
    if (ref.typeOnly || path === CONTENT_ADAPTER) return null;
    return rule("content", `"${spec}" at run time outside ${CONTENT_ADAPTER}`);
  }
  if (spec === "vitest" && inTesting) return null;
  return rule("specifier", `"${spec}" (allowed: relative, @kc/shared, @kc/game-content)`);
}

/**
 * Every purity violation of one non-test source file, as "<path>:<line>: [<rule>] <detail>".
 * `path` is relative to src, as "./physics/facing.ts".
 */
function checkSource(path: string, source: string): string[] {
  const code = stripComments(source);
  const found: { index: number; rule: string; detail: string }[] = [];
  for (const problem of stripperSelfCheck(source, code)) {
    found.push({ index: problem.index, rule: "stripper self-check", detail: problem.detail });
  }
  for (const m of code.matchAll(MODULE_STATE_RE)) {
    const name = m[1] ?? "";
    if (MODULE_STATE_ALLOWED.some((a) => a.file === path && a.name === name)) continue;
    found.push({ index: m.index, rule: "module state", detail: m[0] });
  }
  for (const { rule, re } of PATTERN_RULES) {
    for (const m of code.matchAll(re)) found.push({ index: m.index, rule, detail: m[0] });
  }
  for (const m of code.matchAll(FORBIDDEN_MATH_RE)) {
    const fn = m[1] ?? "";
    if (MATH_ALLOWED.some((a) => a.file === path && a.fn === fn)) continue;
    found.push({ index: m.index, rule: "forbidden maths", detail: m[0] });
  }
  for (const ref of importsOf(code)) {
    const v = importViolation(path, ref);
    if (v !== null) found.push({ index: ref.index, ...v });
  }
  return found
    .sort((a, b) => a.index - b.index || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0))
    .map((f) => `${path}:${lineOf(code, f.index)}: [${f.rule}] ${f.detail}`);
}

// ---- tests --------------------------------------------------------------------------------------

describe("the purity guard on the package", () => {
  const files = import.meta.glob("./**/*.ts", { query: "?raw", import: "default", eager: true });
  const sources = Object.keys(files).filter((path) => !path.endsWith(".test.ts"));

  it("scans every module, the adapter and the test support", () => {
    for (const path of [
      CONTENT_ADAPTER,
      "./index.ts",
      "./match/tick.ts",
      "./physics/facing.ts",
      "./testing/fixtures.ts",
      "./testing/run.ts",
    ]) {
      expect(sources).toContain(path);
    }
    expect(sources.some((p) => p.endsWith(".test.ts"))).toBe(false);
  });

  it("finds no violation in any non-test source file", () => {
    const violations = sources.flatMap((path) => checkSource(path, files[path] ?? ""));
    expect(violations).toEqual([]);
  });

  it("still uses every allow-listed site (a stale entry must be removed)", () => {
    for (const { file, fn } of MATH_ALLOWED) {
      expect(stripComments(files[file] ?? ""), `${file} ${fn}`).toContain(`Math.${fn}(`);
    }
    for (const { file, name } of MODULE_STATE_ALLOWED) {
      expect(stripComments(files[file] ?? ""), `${file} ${name}`).toMatch(
        new RegExp(String.raw`^let ${name}\b`, "m"),
      );
    }
  });
});

const KEYWORDS = [
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "void",
  "delete",
  "throw",
  "yield",
  "await",
  "else",
  "do",
];

describe("the checker", () => {
  const FILE = "./physics/sample.ts";
  /** [rule, path, violating source] */
  const VIOLATIONS: [string, string, string][] = [
    ["Math.random", FILE, "export const r = Math.random();"],
    ["Date", FILE, "const now = Date.now();"],
    ["Date", FILE, "const d = new Date();"],
    ["performance", FILE, "const t = performance.now();"],
    ["timers", FILE, "setTimeout(() => {}, 1);"],
    ["timers", FILE, "setInterval(f, 1);"],
    ["timers", FILE, "queueMicrotask(f);"],
    ["process", FILE, "const e = process.env;"],
    ["crypto", FILE, "const u = crypto.randomUUID();"],
    ["require", FILE, 'const fs = require("node:fs");'],
    ["globalThis", FILE, "globalThis.x = 1;"],
    ["globalThis", FILE, "const g = globalThis;"],
    ["import.meta.glob", FILE, 'const m = import.meta.glob("./*.ts");'],
    ["console", FILE, 'console.log("tick");'],
    ...[
      "window",
      "document",
      "navigator",
      "localStorage",
      "sessionStorage",
      "fetch",
      "XMLHttpRequest",
      "WebSocket",
      "structuredClone",
      "Intl",
    ].map((name): [string, string, string] => ["web or locale global", FILE, `const g = ${name};`]),
    ["web or locale global", FILE, "const c = structuredClone(state);"],
    ["web or locale global", FILE, "const r = fetch(url);"],
    ["web or locale global", FILE, "ids.sort((a, b) => a.localeCompare(b));"],
    ["web or locale global", FILE, "const s = n.toLocaleString();"],
    ["web or locale global", FILE, "const u = s.toLocaleUpperCase();"],
    // A regex literal after each keyword is read as one: its "//" does not start a comment that
    // would hide the call after it.
    ...KEYWORDS.map((kw): [string, string, string] => [
      "Math.random",
      FILE,
      `x = ${kw} /\\/\\//g; Math.random();`,
    ]),
    ["module state", FILE, "let calls = 0;"],
    ["module state", FILE, "export let current = null;"],
    ["module state", FILE, "var legacy = 1;"],
    ["module state", "./content/index.ts", "let other: number | null = null;"],
    ...FORBIDDEN_MATH.map((fn): [string, string, string] => [
      "forbidden maths",
      FILE,
      `const v = Math.${fn}(1, 2);`,
    ]),
    ["forbidden maths", "./interaction/targeting.ts", "const a = Math.atan2(y, x);"],
    ["import: specifier", FILE, 'import { Vector3 } from "three";'],
    ["import: specifier", FILE, 'import type { FC } from "react";'],
    ["import: specifier", FILE, 'import { readFileSync } from "node:fs";'],
    ["import: specifier", FILE, 'import { describe } from "vitest";'],
    ["import: specifier", FILE, 'import "@kc/game-content/src/tuning";'],
    ["import: outside src", FILE, 'import { x } from "../../../shared/src";'],
    ["import: outside src", "./index.ts", 'export * from "../package.json";'],
    ["import: content", FILE, 'import { TUNING } from "@kc/game-content";'],
    ["import: content", FILE, 'import { type Tuning } from "@kc/game-content";'],
    ["import: content", FILE, 'export { findTransition } from "@kc/game-content";'],
    ["import: content", FILE, 'import "@kc/game-content";'],
    ["import: match or snapshot", FILE, 'import { getPlayer } from "../match";'],
    ["import: match or snapshot", "./items/store.ts", 'import { x } from "../snapshot/build";'],
    ["import: match or snapshot", "./environment/a.ts", 'import { type S } from "../match";'],
    ["dynamic import: specifier", FILE, 'const t = await import("three");'],
    ["dynamic import: specifier", FILE, "const m = await import(name);"],
    ["dynamic import: content", FILE, 'const c = await import("@kc/game-content");'],
    ["dynamic import: outside src", FILE, 'const c = await import("../../x");'],
    ["dynamic import: testing", FILE, 'const f = await import("../testing/fixtures");'],
    ["import: testing", FILE, 'import { LEVEL_OPEN } from "../testing/fixtures";'],
    ["import: testing", "./index.ts", 'export { feed } from "./testing/run";'],
    ["import: testing", "./match/tick.ts", 'import type { X } from "../testing";'],
  ];

  it.each(VIOLATIONS)("flags [%s] in %s: %s", (rule, path, source) => {
    const found = checkSource(path, source);
    expect(found.length, found.join("\n")).toBeGreaterThan(0);
    expect(found.join("\n")).toContain(`${path}:1: [${rule}]`);
  });

  it("reports a blanked import line (a block comment that hides one)", () => {
    expect(checkSource(FILE, 'const a = 1;\n/*\nimport "./x";\n*/')).toEqual([
      `${FILE}:3: [stripper self-check] blanked: import "./x";`,
    ]);
  });

  it("reports the line of a violation in a longer file", () => {
    const source = ["// header", "const a = 1;", "", "export const r = Math.random();"].join("\n");
    expect(checkSource(FILE, source)).toEqual([`${FILE}:4: [Math.random] Math.random`]);
  });

  /** [path, allowed source] */
  const ALLOWED: [string, string][] = [
    [FILE, 'import { processingFor } from "../processing";'],
    [FILE, "const cannot_process = processing.length;"],
    [FILE, "const updated = 1; // Date and Math.random() and process.exit() in a comment"],
    [FILE, "/* setTimeout( performance.now() Math.sin(1) */ const x = 1;"],
    [FILE, "/** the station can process. */ export const y = 2;"],
    [FILE, 'const s = "a // not a comment"; const ok = Math.sqrt(4);'],
    [FILE, "const re = /\\/\\/[\"']/g; const z = Math.floor(1.5);"],
    [FILE, "const v = Math.abs(Math.min(Math.max(a, b), Math.round(Math.trunc(c))));"],
    ["./physics/facing.ts", "const a = Math.atan2(y, x);"],
    [FILE, 'import type { MatchState } from "../match";'],
    [FILE, 'export type { Slot } from "../match";'],
    ["./match/tick.ts", 'import { takeTickInputs } from "./inputQueue";'],
    ["./snapshot/build.ts", 'import { getPlayer } from "../match";'],
    [FILE, 'import type { Tuning } from "@kc/game-content";'],
    [CONTENT_ADAPTER, 'import { TUNING } from "@kc/game-content";'],
    [FILE, 'import { TICK_RATE } from "@kc/shared";'],
    ["./testing/content.ts", 'import { beforeEach } from "vitest";'],
    ["./testing/match.ts", 'import { LEVEL_KITCHEN } from "./fixtures";'],
    [FILE, 'type T = typeof import("./types");'],
    [FILE, "// console.log is fine in a comment\nconst k = 1;"],
    [FILE, "const consoleLines = 3;"],
    [FILE, 'const type = "serving-window"; const w = view.window;'],
    [FILE, "const fetched = 1; const documented = 2; const windowed = 3;"],
    [FILE, "const sorted = ids.sort((a, b) => a - b);"],
    ["./content/index.ts", "let installed: ContentSource | null = null;"],
    ["./content/index.ts", "let defaultSource: ContentSource | null = null;"],
    [FILE, "export function f(): void {\n  let x = 1;\n  x += 1;\n}"],
    [FILE, "const n = 1; // let x = 2;"],
  ];

  it.each(ALLOWED)("allows in %s: %s", (path, source) => {
    expect(checkSource(path, source)).toEqual([]);
  });
});

describe("Task 1's content import rule, now part of the checker", () => {
  it("tells run-time imports from type-only ones", () => {
    expect(hasRuntimeContentImport(`import { TUNING } from "@kc/game-content";`)).toBe(true);
    expect(hasRuntimeContentImport(`import {\n  type A,\n  B,\n} from "@kc/game-content";`)).toBe(
      true,
    );
    // verbatimModuleSyntax keeps `import { type A }` as a side-effect import.
    expect(hasRuntimeContentImport(`import { type A } from "@kc/game-content";`)).toBe(true);
    expect(hasRuntimeContentImport(`export { findTransition } from "@kc/game-content";`)).toBe(
      true,
    );
    expect(hasRuntimeContentImport(`import "@kc/game-content";`)).toBe(true);
    expect(hasRuntimeContentImport(`import type { A } from "@kc/game-content";`)).toBe(false);
    expect(hasRuntimeContentImport(`import type {\n  A,\n  B,\n} from "@kc/game-content";`)).toBe(
      false,
    );
    expect(hasRuntimeContentImport(`export type { A } from "@kc/game-content";`)).toBe(false);
    expect(hasRuntimeContentImport(`import { x } from "@kc/shared";`)).toBe(false);
  });
});
