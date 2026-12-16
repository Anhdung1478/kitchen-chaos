import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALL_MODEL_KEYS,
  LEVEL_IDS,
  STATION_TYPES,
  TILE_TYPES,
  parseModelKey,
  type ModelKey,
} from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import type { ModelVariant } from "../registry";
import { captureConsole } from "../testing/model-assertions";
import { fixtureLayout } from "./helpers";
import { MILESTONE_5_ENV_KEYS, MILESTONE_5_REASON } from "./milestone5";

const console_ = captureConsole();
let kit: RendererKit;
beforeAll(() => {
  kit = createRendererKit();
});
afterAll(() => {
  kit.dispose();
  console_.restore();
});

/** The variant a key needs: env models take the fixture layout of their level. */
function variantFor(key: ModelKey): ModelVariant | undefined {
  const parsed = parseModelKey(key);
  if (parsed?.family !== "env") return undefined;
  return { theme: parsed.level, layout: fixtureLayout(parsed.level) };
}

describe("coverage: every model key has a real model", () => {
  const built = ALL_MODEL_KEYS.filter((key) => !MILESTONE_5_ENV_KEYS.includes(key));

  it("knows the 99 keys", () => {
    expect(ALL_MODEL_KEYS).toHaveLength(99);
  });

  it.each(built)("%s is not a blockout and builds", (key) => {
    expect(kit.registry.isBlockout(key)).toBe(false);
    const object = kit.registry.createSync(key, variantFor(key));
    const meta = getModelMeta(object);
    expect(meta).not.toBeNull();
    expect(meta?.blockout).toBe(false);
    expect(meta?.family).toBe(parseModelKey(key)?.family);
  });

  it("leaves a blockout only on the environments that Milestone 5 builds", () => {
    const blockouts = ALL_MODEL_KEYS.filter((key) => kit.registry.isBlockout(key));
    expect(blockouts.sort()).toEqual([...MILESTONE_5_ENV_KEYS].sort());
  });

  for (const key of MILESTONE_5_ENV_KEYS) {
    it.todo(`${key} is a real environment model (${MILESTONE_5_REASON})`);
  }

  describe("stations and tiles in every theme", () => {
    const keys = [
      ...STATION_TYPES.map((s) => `station:${s}`),
      ...TILE_TYPES.map((t) => `tile:${t}`),
    ];
    for (const theme of LEVEL_IDS) {
      it.each(keys)(`%s in ${theme} has metadata of its family`, (key) => {
        const object = kit.registry.createSync(key, { theme });
        const meta = getModelMeta(object);
        expect(meta, `${key} (${theme})`).not.toBeNull();
        expect(meta?.family).toBe(parseModelKey(key)?.family);
        expect(meta?.blockout).toBe(false);
      });
    }
  });

  it("builds every key silently", () => {
    expect(console_.warnings).toEqual([]);
  });
});
