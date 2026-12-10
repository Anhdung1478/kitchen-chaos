import { Group, Mesh, MeshBasicMaterial, BoxGeometry, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "./kit";
import { getModelMeta } from "./meta";
import {
  ModelNotReadyError,
  UnknownModelKeyError,
  createModelRegistry,
  type ModelFactory,
} from "./registry";
import { captureConsole } from "./testing/model-assertions";

const kits: RendererKit[] = [];
function setup(options?: Parameters<typeof createModelRegistry>[1]) {
  const kit = createRendererKit();
  kits.push(kit);
  return createModelRegistry(() => kit, options);
}
afterEach(() => {
  for (const kit of kits.splice(0)) kit.dispose();
});

const sharedGeometry = new BoxGeometry(1, 1, 1);
const sharedMaterial = new MeshBasicMaterial();
function counting(): { factory: ModelFactory; calls: () => number } {
  let n = 0;
  return {
    factory: () => {
      n += 1;
      return new Mesh(sharedGeometry, sharedMaterial);
    },
    calls: () => n,
  };
}

describe("register", () => {
  it("rejects keys that do not parse", () => {
    const registry = setup();
    expect(() => registry.register("station:oven", () => new Group())).toThrow(
      UnknownModelKeyError,
    );
  });

  it("rejects duplicates unless replace is set", () => {
    const registry = setup();
    registry.register("station:sink", () => new Group());
    expect(() => registry.register("station:sink", () => new Group())).toThrow(
      "duplicate model key station:sink",
    );
    expect(() =>
      registry.register("station:sink", () => new Group(), { replace: true }),
    ).not.toThrow();
  });

  it("drops cached templates on replace", () => {
    const registry = setup();
    const a = counting();
    const b = counting();
    registry.register("station:sink", a.factory);
    registry.createSync("station:sink");
    registry.register("station:sink", b.factory, { replace: true });
    registry.createSync("station:sink");
    expect(b.calls()).toBe(1);
  });
});

describe("create", () => {
  it("falls back to the key without the method and keeps the requested key in the meta", () => {
    const registry = setup();
    const c = counting();
    registry.register("ingredient:egg:cooked", c.factory);
    expect(registry.resolve("ingredient:egg:cooked:fry")).toBe("ingredient:egg:cooked");
    const object = registry.createSync("ingredient:egg:cooked:fry");
    expect(c.calls()).toBe(1);
    expect(getModelMeta(object)?.key).toBe("ingredient:egg:cooked:fry");
  });

  it("runs a template factory once and shares geometry and material between clones", () => {
    const registry = setup();
    const c = counting();
    registry.register("cookware:pot", c.factory);
    const a = registry.createSync("cookware:pot") as Mesh;
    const b = registry.createSync("cookware:pot") as Mesh;
    expect(c.calls()).toBe(1);
    expect(a).not.toBe(b);
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).toBe(b.material);
  });

  it("keys the template by theme and ingredient", () => {
    const registry = setup();
    const c = counting();
    registry.register("station:crate", c.factory);
    registry.createSync("station:crate", { ingredient: "pork" });
    registry.createSync("station:crate", { ingredient: "pork" });
    registry.createSync("station:crate", { ingredient: "egg" });
    registry.createSync("station:crate", { theme: "night-market" });
    expect(c.calls()).toBe(3);
  });

  it("passes the resolved variant to the factory", () => {
    const registry = setup();
    let seen: unknown = null;
    registry.register("station:crate", (ctx) => {
      seen = ctx.variant;
      return new Group();
    });
    registry.createSync("station:crate");
    expect(seen).toEqual({ theme: "starter-kitchen", ingredient: null, layout: null });
  });

  it("calls a fresh factory every time", () => {
    const registry = setup();
    const c = counting();
    registry.register("chef:tomato", c.factory, { mode: "fresh" });
    registry.createSync("chef:tomato");
    registry.createSync("chef:tomato");
    expect(c.calls()).toBe(2);
  });

  it("throws UnknownModelKeyError for an unresolved key without a blockout", () => {
    const registry = setup();
    expect(() => registry.create("station:sink")).toThrow(UnknownModelKeyError);
  });
});

describe("async factories", () => {
  it("createSync throws until the template is preloaded", async () => {
    const registry = setup();
    registry.register("dish:ramen", async () => new Group());
    expect(() => registry.createSync("dish:ramen")).toThrow(ModelNotReadyError);
    await registry.preload(["dish:ramen"]);
    expect(registry.createSync("dish:ramen")).toBeInstanceOf(Group);
  });

  it("shares one factory call between concurrent creates", async () => {
    const registry = setup();
    let calls = 0;
    registry.register("dish:ramen", async () => {
      calls += 1;
      await Promise.resolve();
      return new Group();
    });
    const [a, b] = await Promise.all([
      registry.create("dish:ramen") as Promise<Object3D>,
      registry.create("dish:ramen") as Promise<Object3D>,
    ]);
    expect(calls).toBe(1);
    expect(a).not.toBe(b);
  });
});

describe("misses", () => {
  it("falls back to the blockout and warns once per key", () => {
    const registry = setup({ blockout: () => new Group() });
    const spy = captureConsole();
    try {
      // Well-formed but not registered, and one that parseModelKey rejects.
      const a = registry.createSync("station:sink");
      const b = registry.createSync("ingredient:pork:burnt:grill");
      registry.createSync("station:sink");
      registry.createSync("nonsense");
      expect(getModelMeta(a)?.key).toBe("station:sink");
      expect(getModelMeta(b)?.key).toBe("ingredient:pork:burnt:grill");
      expect(spy.warnings.filter((w) => w.includes("station:sink"))).toHaveLength(1);
      expect(spy.warnings.filter((w) => w.includes("nonsense"))).toHaveLength(1);
    } finally {
      spy.restore();
    }
  });
});
