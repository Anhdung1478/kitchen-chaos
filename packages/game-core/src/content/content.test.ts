import { TUNING } from "@kc/game-content";
import { afterEach, describe, expect, it } from "vitest";
import { FIXTURE_CONTENT } from "../testing/content";
import { content, setContentSource, ticks, transitionFor, tuning } from "./index";

declare global {
  interface ImportMeta {
    glob(
      pattern: string,
      options: { query: "?raw"; import: "default"; eager: true },
    ): Record<string, string>;
  }
}

afterEach(() => {
  setContentSource(null);
});

describe("content source", () => {
  it("returns the installed source while one is installed", () => {
    setContentSource(FIXTURE_CONTENT);
    expect(content()).toBe(FIXTURE_CONTENT);
    expect(tuning().walkSpeed).toBe(4.2);
  });

  it("restores the default source on null", () => {
    setContentSource(FIXTURE_CONTENT);
    setContentSource(null);
    expect(content()).not.toBe(FIXTURE_CONTENT);
  });

  it("builds the default source from the real content", () => {
    setContentSource(null);
    expect(content().tuning).toBe(TUNING);
    expect(() => content().ingredient("nope")).toThrow(/^unknown ingredient: nope$/);
    expect(content().cookware("pan").capacity).toBe(1);
  });

  it("throws the content message for an unknown fixture ingredient", () => {
    expect(() => FIXTURE_CONTENT.ingredient("nope")).toThrow(/^unknown ingredient: nope$/);
  });
});

describe("ticks", () => {
  it("rounds seconds to whole ticks at the shared tick rate", () => {
    expect(ticks(1.5)).toBe(90);
    expect(ticks(0.15)).toBe(9);
    expect(ticks(2.5)).toBe(150);
    expect(ticks(0.6)).toBe(36);
  });
});

describe("transitionFor", () => {
  it("finds the transition whose from and via both match", () => {
    const pork = FIXTURE_CONTENT.ingredient("pork");
    expect(transitionFor(pork, "raw", "chop")?.seconds).toBe(2);
    expect(transitionFor(pork, "chopped", "grill")?.seconds).toBe(8);
    expect(transitionFor(pork, "raw", "grill")).toBeUndefined();
  });
});

// ---- only the adapter imports @kc/game-content at run time -----------------------------------

const CONTENT_SPEC = String.raw`["']@kc/game-content["']`;
const FROM_STATEMENT = new RegExp(
  String.raw`(?:^|[\n;])\s*(?:import|export)\s+([^;]*?)\bfrom\s*${CONTENT_SPEC}`,
  "g",
);
const SIDE_EFFECT = new RegExp(String.raw`(?:^|[\n;])\s*import\s*${CONTENT_SPEC}`);

/** True if the source imports or re-exports @kc/game-content in a way that survives compilation. */
function hasRuntimeContentImport(source: string): boolean {
  if (SIDE_EFFECT.test(source)) return true;
  for (const match of source.matchAll(FROM_STATEMENT)) {
    const clause = (match[1] ?? "").trimStart();
    if (!/^type[\s{*]/.test(clause)) return true;
  }
  return false;
}

describe("content import rule", () => {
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

  it("holds for every non-test file under src except the adapter", () => {
    const files = import.meta.glob("../**/*.ts", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    const paths = Object.keys(files);
    // The scan reaches the adapter itself and the other modules.
    expect(paths).toContain("./index.ts");
    expect(paths).toContain("../testing/fixtures.ts");
    expect(paths).toContain("../match/types.ts");
    const offenders = paths.filter(
      (path) =>
        !path.endsWith(".test.ts") &&
        path !== "./index.ts" &&
        hasRuntimeContentImport(files[path] ?? ""),
    );
    expect(offenders).toEqual([]);
  });
});
