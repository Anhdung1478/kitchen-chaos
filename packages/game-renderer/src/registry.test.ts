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
    expect(seen).toEqual({
      theme: "starter-kitchen",
      ingredient: null,
      layout: null,
      joined: null,
    });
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
    const registry = setup({ blockout: () => new Group(), development: true });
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

describe("miss warnings", () => {
  const warningsFor = (development: boolean): string[] => {
    const registry = setup({ blockout: () => new Group(), development });
    const spy = captureConsole();
    try {
      registry.createSync("station:sink");
      registry.createSync("station:sink");
      registry.createSync("tile:wall");
      return spy.warnings;
    } finally {
      spy.restore();
    }
  };

  it("warns exactly once per key in development", () => {
    const warnings = warningsFor(true);
    expect(warnings.filter((w) => w.includes("station:sink"))).toHaveLength(1);
    expect(warnings.filter((w) => w.includes("tile:wall"))).toHaveLength(1);
  });

  it("never warns in production mode", () => {
    expect(warningsFor(false)).toEqual([]);
  });
});

describe("burnt keys with a method", () => {
  it("fall back to the burnt look in the one fallback chain", () => {
    const registry = setup();
    registry.register("ingredient:pork:burnt", () => new Group());
    expect(registry.resolve("ingredient:pork:burnt:grill")).toBe("ingredient:pork:burnt");
    expect(() => registry.register("ingredient:pork:burnt:grill", () => new Group())).not.toThrow();
    expect(registry.resolve("ingredient:pork:burnt:grill")).toBe("ingredient:pork:burnt:grill");
  });
});

describe("use after dispose", () => {
  it("throws from create, createSync and preload", async () => {
    const kit = createRendererKit();
    const registry = createModelRegistry(() => kit);
    registry.register("station:sink", () => new Group());
    kit.dispose();
    expect(() => registry.create("station:sink")).toThrow(/disposed/);
    expect(() => registry.createSync("station:sink")).toThrow(/disposed/);
    await expect(registry.preload(["station:sink"])).rejects.toThrow(/disposed/);
  });

  it("stores nothing when a factory promise resolves after dispose", async () => {
    const kit = createRendererKit();
    const registry = createModelRegistry(() => kit);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    registry.register("dish:ramen", async () => {
      await gate;
      return new Group();
    });
    const pending = registry.create("dish:ramen") as Promise<Object3D>;
    const outcome = expect(pending).rejects.toThrow(/disposed/);
    kit.dispose();
    release();
    await outcome;
    expect(kit.geometries.stats().entries).toBe(0);
  });

  it("makes the geometry cache refuse new entries", () => {
    const kit = createRendererKit();
    kit.dispose();
    expect(() => kit.geometries.get("x", () => new BoxGeometry())).toThrow(/after dispose/);
  });
});

describe("clone isolation", () => {
  it("leaves the template and other clones untouched when one clone is changed", () => {
    const registry = setup();
    registry.register("cookware:pot", () => {
      const mesh = new Mesh(sharedGeometry, sharedMaterial);
      mesh.add(new Mesh(sharedGeometry, sharedMaterial));
      return mesh;
    });
    const a = registry.createSync("cookware:pot");
    const b = registry.createSync("cookware:pot");
    const before = JSON.stringify(b.userData);
    a.position.set(3, 4, 5);
    a.visible = false;
    a.children[0]?.position.set(1, 1, 1);
    a.userData["kc"].key = "mutated";
    const c = registry.createSync("cookware:pot");
    expect(b.position.toArray()).toEqual([0, 0, 0]);
    expect(b.visible).toBe(true);
    expect(b.children[0]?.position.toArray()).toEqual([0, 0, 0]);
    expect(JSON.stringify(b.userData)).toBe(before);
    expect(getModelMeta(c)?.key).toBe("cookware:pot");
  });
});
