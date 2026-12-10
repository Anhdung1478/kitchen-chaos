import { describe, expect, it } from "vitest";

describe("determinism", () => {
  it("uses no Math.random in any non-test source file", () => {
    const files = import.meta.glob("./**/*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([path]) => !path.endsWith(".test.ts"));
    expect(sources.map(([path]) => path)).toContain("./geometry.ts");
    const offenders = sources.filter(([, text]) => /Math\s*\.\s*random/.test(text)).map(([p]) => p);
    expect(offenders).toEqual([]);
  });
});
