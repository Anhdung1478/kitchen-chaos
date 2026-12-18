import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("zodJitless", () => {
  it("sets jitless on zod's global configuration object", async () => {
    await import("./zodJitless");
    const holder = globalThis as { __zod_globalConfig?: { jitless?: boolean } };
    expect(holder.__zod_globalConfig?.jitless).toBe(true);
  });

  it("is the first import of main.tsx, before anything that loads zod", () => {
    const main = readFileSync(join(import.meta.dirname, "main.tsx"), "utf8");
    const firstImport = main.split(/\r?\n/).find((line) => line.startsWith("import "));
    expect(firstImport).toBe('import "./zodJitless";');
  });
});
