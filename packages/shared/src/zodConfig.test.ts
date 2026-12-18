import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import * as shared from "./index";
import { disableZodJit } from "./zodConfig";

afterEach(() => {
  z.config({ jitless: false });
});

describe("disableZodJit", () => {
  it("is not applied by importing the package or the module (the server keeps zod's JIT)", () => {
    expect(shared.TICK_RATE).toBe(60);
    expect(z.config().jitless).not.toBe(true);
  });

  it("turns on zod's jitless mode when called", () => {
    disableZodJit();
    expect(z.config().jitless).toBe(true);
  });

  it.each([
    ["without it, zod compiles a new schema with the Function constructor", false],
    ["with it, zod never calls the Function constructor for a schema built afterwards", true],
  ])("%s", (_name, jitless) => {
    if (jitless) disableZodJit();
    const original = globalThis.Function;
    let calls = 0;
    globalThis.Function = new Proxy(original, {
      apply(target, thisArg, args: unknown[]) {
        calls += 1;
        return Reflect.apply(target, thisArg, args) as unknown;
      },
      construct(target, args: unknown[]) {
        calls += 1;
        return Reflect.construct(target, args) as object;
      },
    });
    try {
      const schema = z.object({ name: z.string(), score: z.number() });
      expect(schema.parse({ name: "chef", score: 3 })).toEqual({ name: "chef", score: 3 });
    } finally {
      globalThis.Function = original;
    }
    if (jitless) expect(calls).toBe(0);
    else expect(calls).toBeGreaterThan(0);
  });
});
