import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(css|tsx?)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

const files = sourceFiles(SRC).map((path) => ({ path, text: readFileSync(path, "utf8") }));

/** Every custom property that is read with var(...) anywhere in the client. */
const referenced = new Set<string>();
/** Every custom property that is declared in a stylesheet or set inline by a component. */
const declared = new Set<string>();
for (const { path, text } of files) {
  for (const m of text.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) referenced.add(m[1] as string);
  if (path.endsWith(".css")) {
    for (const m of text.matchAll(/(?:^|[;{\s])(--[a-z0-9-]+)\s*:/gi)) declared.add(m[1] as string);
  } else {
    for (const m of text.matchAll(/["'`](--[a-z0-9-]+)["'`:]/gi)) declared.add(m[1] as string);
  }
}

describe("custom properties", () => {
  it("every var(--x) used in the client has a declaration somewhere", () => {
    // A name ending in "-" is the start of a computed one (`var(--kc-slot-${colour})`): some
    // declared property must begin with it.
    const missing = [...referenced].filter((name) =>
      name.endsWith("-") ? ![...declared].some((d) => d.startsWith(name)) : !declared.has(name),
    );
    expect(missing.sort()).toEqual([]);
  });

  it("tokens.css only builds on tokens that tokens.css itself declares", () => {
    // A value such as `0 3px 0 var(--kc-edge)` on :root is computed on :root, so a property that
    // only a component sets (like --kc-edge) is empty there and the whole declaration is invalid.
    const tokens = readFileSync(join(import.meta.dirname, "tokens.css"), "utf8");
    const own = new Set([...tokens.matchAll(/(?:^|[;{\s])(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
    const dangling: string[] = [];
    for (const m of tokens.matchAll(/(--[a-z0-9-]+)\s*:([^;]+);/gi)) {
      for (const use of (m[2] as string).matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
        if (!own.has(use[1])) dangling.push(`${m[1]} -> ${use[1]}`);
      }
    }
    expect(dangling).toEqual([]);
  });

  it("has no hard offset shadow (0 Npx 0 colour) in the tokens", () => {
    const tokens = readFileSync(join(import.meta.dirname, "tokens.css"), "utf8");
    // An inset light edge and a one-pixel text shadow are not a drop edge.
    const shadows = [...tokens.matchAll(/--kc-shadow-(?!primary-text)[a-z-]+:\s*([^;]+);/g)];
    expect(shadows.length).toBeGreaterThan(0);
    for (const [, value] of shadows)
      expect(value).not.toMatch(/(?<!inset )\b0 [\d.]*[1-9]\d*(px|rem) 0 /);
  });
});
