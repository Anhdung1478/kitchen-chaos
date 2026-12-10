import { Group, Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { createRendererKit } from "../kit";
import { setModelMeta } from "../meta";
import { createFxSystem } from "./fx-system";
import { FX_BURST_KINDS, FX_LOOP_KINDS } from "./kinds";

/**
 * Headless tests cannot watch the garbage collector, so this counts constructions instead: every maths class the fx
 * code could build is replaced (for every module importing "three") by a subclass that tallies its constructor, and
 * the global typed-array constructors are wrapped in counting proxies while the measured updates run.
 *
 * It cannot see object and array literals, spreads, closures, iterators (for-of, destructuring), boxed numbers or
 * allocations inside three's own modules (they import the real classes): those are kept out by structure (index
 * loops, module-level scratch, no literals in the update and spawn paths) and by review, not by this test.
 */
const tally = vi.hoisted(() => {
  const counts = new Map<string, number>();
  return {
    counts,
    add(name: string): void {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    },
  };
});

vi.mock("three", async (importOriginal) => {
  const three = await importOriginal<typeof import("three")>();
  class Vector3 extends three.Vector3 {
    constructor(...args: ConstructorParameters<typeof three.Vector3>) {
      super(...args);
      tally.add("Vector3");
    }
  }
  class Quaternion extends three.Quaternion {
    constructor(...args: ConstructorParameters<typeof three.Quaternion>) {
      super(...args);
      tally.add("Quaternion");
    }
  }
  class Matrix4 extends three.Matrix4 {
    constructor() {
      super();
      tally.add("Matrix4");
    }
  }
  class Color extends three.Color {
    constructor(...args: ConstructorParameters<typeof three.Color>) {
      super(...args);
      tally.add("Color");
    }
  }
  class Euler extends three.Euler {
    constructor(...args: ConstructorParameters<typeof three.Euler>) {
      super(...args);
      tally.add("Euler");
    }
  }
  return { ...three, Vector3, Quaternion, Matrix4, Color, Euler };
});

const TYPED_ARRAYS = [
  "Float32Array",
  "Float64Array",
  "Uint32Array",
  "Uint16Array",
  "Uint8Array",
  "Int32Array",
] as const;

/** Runs fn with every typed-array constructor counting into tally. */
function countingTypedArrays(fn: () => void): void {
  const global = globalThis as unknown as Record<string, unknown>;
  const originals = TYPED_ARRAYS.map((name) => [name, global[name]] as const);
  for (const [name, original] of originals) {
    global[name] = new Proxy(original as new (...args: unknown[]) => object, {
      construct(target, args, newTarget) {
        tally.add(name);
        return Reflect.construct(target, args, newTarget) as object;
      },
    });
  }
  try {
    fn();
  } finally {
    for (const [name, original] of originals) global[name] = original;
  }
}

describe("the fx system's steady state", () => {
  it("constructs no maths objects and no typed arrays across 600 updates of a full load", () => {
    const kit = createRendererKit();
    const fx = createFxSystem(kit);
    const scene = new Scene();
    scene.add(fx.root);
    const pot = new Group();
    setModelMeta(pot, {
      key: "cookware:pot",
      family: "cookware",
      blockout: false,
      anchors: { fx: [0, 0.3, 0] },
      footprint: [0.3, 0.3],
    });
    pot.rotation.y = 0.5;
    scene.add(pot);
    // Every loop kind, fixed and following an object with an fx anchor.
    for (const kind of FX_LOOP_KINDS) {
      fx.loop(kind, { x: 1, y: 0, z: 0 }, { direction: { x: 1, y: 0, z: 0 } });
      fx.loop(kind, pot);
    }
    const options = { color: 0, scale: 1.2 };
    const at = { x: 0, y: 0.6, z: 0 };
    let frame = 0;
    const run = (frames: number): void => {
      for (let i = 0; i < frames; i += 1, frame += 1) {
        if (frame % 30 === 0) {
          const kind = FX_BURST_KINDS[(frame / 30) % FX_BURST_KINDS.length] ?? "sparkle";
          fx.burst(kind, at, options);
        }
        pot.position.x = Math.sin(frame * 0.05);
        kit.update(1 / 60, null);
      }
    };
    run(240); // warm-up: the pools fill, every code path has run
    // The mock reaches the fx code: each loop handle built its two vectors through it.
    expect(tally.counts.get("Vector3")).toBeGreaterThanOrEqual(4 * FX_LOOP_KINDS.length);
    tally.counts.clear();
    countingTypedArrays(() => run(600));
    expect(Object.fromEntries(tally.counts)).toEqual({});
    expect(fx.stats().live).toBeGreaterThan(100);
    // The counting works: a construction during the window is seen.
    countingTypedArrays(() => new Float32Array(1));
    expect(tally.counts.get("Float32Array")).toBe(1);
  });
});
