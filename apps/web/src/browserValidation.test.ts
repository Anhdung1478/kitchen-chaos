import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const disableZodJit = vi.hoisted(() => vi.fn());
vi.mock("@kc/shared/zod-config", () => ({ disableZodJit }));

describe("browserValidation", () => {
  it("turns on zod's jitless mode when imported", async () => {
    await import("./browserValidation");
    expect(disableZodJit).toHaveBeenCalledTimes(1);
  });

  it("is the first import of main.tsx, before anything that builds @kc/shared's schemas", () => {
    const main = readFileSync(join(import.meta.dirname, "main.tsx"), "utf8");
    const firstImport = main.split(/\r?\n/).find((line) => line.startsWith("import "));
    expect(firstImport).toBe('import "./browserValidation";');
  });
});
