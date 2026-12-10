import { OrthographicCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { createRendererKit } from "../kit";
import { createTextFx } from "./text-fx";

/**
 * Headless tests cannot watch the garbage collector, so this counts constructions instead (the same method as the fx
 * system's test): every maths class the text code could build is replaced, for every module importing "three", by a
 * subclass that tallies its constructor, and the typed-array constructors are wrapped in counting proxies while the
 * measured updates run. Texts change during the measured window, so laying out new strings is measured too.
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
  "Int8Array",
  "Int32Array",
] as const;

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

describe("the text effects' steady state", () => {
  it("constructs no maths objects and no typed arrays across 500 updates, new texts included", () => {
    const kit = createRendererKit();
    const fx = createTextFx(kit);
    const camera = new OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 200);
    camera.position.set(0, 9, 7);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const at = { x: 0, y: 0.7, z: 0 };
    const words = ["COOK!", "NẤU!", "SẴN SÀNG", "HẾT GIỜ"];
    let frame = 0;
    const run = (frames: number): void => {
      for (let i = 0; i < frames; i += 1, frame += 1) {
        if (frame % 20 === 0) {
          at.x = (frame % 7) - 3;
          fx.scorePopup(at, 10 + (frame % 190), { combo: 1 + (frame % 4) });
        }
        if (frame % 70 === 0) {
          const step = (frame / 70) % 5;
          if (step < 4)
            fx.countdown(step === 0 ? 0 : ((4 - step) as 1 | 2 | 3), { word: words[frame % 4] });
          else fx.countdown(3);
        }
        kit.update(1 / 60, camera);
      }
    };
    // Warm-up: every character and every code path has been seen, the pools have filled.
    run(900);
    expect(fx.count.strokes).toBeGreaterThan(0);
    // The mock reaches the text code: its pool built its scratch matrices through it.
    expect(tally.counts.get("Matrix4")).toBeGreaterThanOrEqual(3);
    tally.counts.clear();
    countingTypedArrays(() => run(500));
    expect(Object.fromEntries(tally.counts)).toEqual({});
    // The counting works: a construction during the window is seen.
    countingTypedArrays(() => new Float32Array(1));
    expect(tally.counts.get("Float32Array")).toBe(1);
    kit.dispose();
  });
});
