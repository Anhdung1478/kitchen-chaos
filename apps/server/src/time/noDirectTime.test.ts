import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PATTERNS: readonly RegExp[] = [
  /\bDate\.now\s*\(/,
  /new Date\(\s*\)/,
  /\bperformance\.now\s*\(/,
  /(?<![\w.])(setTimeout|setInterval|setImmediate)\s*\(/,
  /globalThis\.(setTimeout|setInterval|setImmediate)/,
];

export function findDirectTime(text: string): number[] {
  const hits: number[] = [];
  text.split("\n").forEach((line, i) => {
    if (PATTERNS.some((p) => p.test(line))) hits.push(i + 1);
  });
  return hits;
}

const SRC = fileURLToPath(new URL("..", import.meta.url));
const EXCLUDED = new Set(["time/clock.ts", "time/manualClock.ts"]);

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? listFiles(p) : [p];
  });
}

describe("matcher", () => {
  it("flags direct time use", () => {
    expect(findDirectTime("Date.now()")).toEqual([1]);
    expect(findDirectTime("setTimeout(f, 1)")).toEqual([1]);
  });
  it("does not flag injected time or dated values", () => {
    expect(findDirectTime("clock.setTimeout(f, 1)")).toEqual([]);
    expect(findDirectTime("new Date(ms)")).toEqual([]);
  });
});

describe("server source", () => {
  it("never reads the time directly", () => {
    const offenders: string[] = [];
    for (const file of listFiles(SRC)) {
      const rel = relative(SRC, file).split(sep).join("/");
      if (!rel.endsWith(".ts") || rel.endsWith(".test.ts")) continue;
      if (EXCLUDED.has(rel) || rel.startsWith("generated/")) continue;
      for (const line of findDirectTime(readFileSync(file, "utf8"))) {
        offenders.push(`${rel}:${line}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
