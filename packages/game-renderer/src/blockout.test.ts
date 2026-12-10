import { afterAll, describe, expect, it } from "vitest";
import { INGREDIENT_IDS, STATION_TYPES, parseModelKey } from "./keys";
import { ALL_MODEL_KEYS } from "./keys";
import { createBlockout } from "./blockout";
import { createRendererKit, type RendererKit } from "./kit";
import { getModelMeta } from "./meta";
import { createModelRegistry } from "./registry";
import { DEFAULT_ANCHORS } from "./style/proportions";
import {
  expectFitsFootprint,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "./testing/model-assertions";

describe("blockouts", () => {
  const built = createRendererKit();
  // The fallback itself: a registry with no built-in families, so every key resolves to a blockout
  // however many families have landed. development: false keeps the fallback warnings out of the output.
  const kit: RendererKit = {
    ...built,
    registry: createModelRegistry(() => kit, { blockout: createBlockout, development: false }),
  };

  it("fits every station in one tile and stands on the ground", () => {
    for (const type of STATION_TYPES) {
      const object = kit.registry.createSync(`station:${type}`);
      expectFitsFootprint(object, 0.5, 0.5, 1.6);
      expectOnGround(object);
    }
  });

  it("fits every ingredient look", () => {
    for (const id of INGREDIENT_IDS) {
      for (const key of ALL_MODEL_KEYS.filter((k) => k.startsWith(`ingredient:${id}:`))) {
        const object = kit.registry.createSync(key);
        expectFitsFootprint(object, 0.25, 0.25, 0.4);
        expectOnGround(object);
        expectWithinBudget(object, "ingredient");
      }
    }
  });

  it("carries blockout meta with the family anchors", () => {
    for (const key of ALL_MODEL_KEYS) {
      const parsed = parseModelKey(key);
      const meta = getModelMeta(kit.registry.createSync(key));
      expect(meta?.blockout, key).toBe(true);
      expect(meta?.key).toBe(key);
      expect(meta?.anchors).toEqual(parsed ? DEFAULT_ANCHORS[parsed.family] : undefined);
    }
  });

  it("resolves every key synchronously to a model with matching meta, with the built-ins", () => {
    for (const key of ALL_MODEL_KEYS) {
      const object = built.registry.createSync(key);
      expect(getModelMeta(object)?.key, key).toBe(key);
    }
  });

  it("places the tiles as specified", () => {
    expect(measure(kit.registry.createSync("tile:floor")).box.max.y).toBeCloseTo(0, 5);
    expect(measure(kit.registry.createSync("tile:water")).box.max.y).toBeCloseTo(-0.2, 5);
    expect(measure(kit.registry.createSync("tile:wall")).size.y).toBeCloseTo(1.3, 5);
    expect(measure(kit.registry.createSync("env:starter-kitchen")).triangles).toBe(0);
  });

  it("sets the chef on the ground, and counter-type stations at the counter height", () => {
    expectOnGround(kit.registry.createSync("chef:tomato"));
    expect(measure(kit.registry.createSync("station:counter")).box.max.y).toBeCloseTo(0.62, 3);
  });

  it("shares geometry between instances", () => {
    const a = measure(kit.registry.createSync("station:stove"));
    const b = measure(kit.registry.createSync("station:stove"));
    expect(a.signature).toBe(b.signature);
  });

  afterAll(() => {
    built.dispose();
  });
});
