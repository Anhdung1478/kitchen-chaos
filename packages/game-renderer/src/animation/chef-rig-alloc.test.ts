import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { createRendererKit } from "../kit";
import { createChef, type ChefDriveInput } from "./chef-rig";
import { CHEF_GESTURES } from "./poses";

/**
 * Headless tests cannot watch the garbage collector, so this counts constructions instead (the same guard as the fx
 * system's): every maths class the rig could build is replaced, for every module importing "three", by a subclass
 * that tallies its constructor, and the typed-array constructors count while the measured updates run.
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
  class Euler extends three.Euler {
    constructor(...args: ConstructorParameters<typeof three.Euler>) {
      super(...args);
      tally.add("Euler");
    }
  }
  class Color extends three.Color {
    constructor(...args: ConstructorParameters<typeof three.Color>) {
      super(...args);
      tally.add("Color");
    }
  }
  return { ...three, Vector3, Quaternion, Matrix4, Euler, Color };
});

const TYPED_ARRAYS = ["Float32Array", "Float64Array", "Uint32Array", "Uint16Array"] as const;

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

describe("the chef rig's steady state", () => {
  it("constructs no maths objects and no typed arrays, and reuses its event array, across every state", () => {
    const kit = createRendererKit();
    const rigs = (["tomato", "taro", "peach", "basil"] as const).map((id, i) =>
      createChef(kit, id, { slot: i as 0 | 1 | 2 | 3 }),
    );
    for (const rig of rigs) rig.attach(new Group());
    // The mock reaches the rig: building the chefs made vectors through it.
    expect(tally.counts.get("Vector3") ?? 0).toBeGreaterThan(0);

    const inputs: ChefDriveInput[] = [
      { speed: 0, dashing: false, activity: "none", carrying: false, connected: true },
      { speed: 2, dashing: false, activity: "none", carrying: true, connected: true },
      { speed: 4.2, dashing: false, activity: "none", carrying: true, connected: true },
      { speed: 11, dashing: true, activity: "none", carrying: false, connected: true },
      { speed: 0, dashing: false, activity: "chop", carrying: false, connected: true },
      { speed: 0, dashing: false, activity: "cook", carrying: false, connected: true },
      { speed: 0, dashing: false, activity: "wash", carrying: false, connected: true },
      { speed: 0, dashing: false, activity: "spray", carrying: true, connected: true },
      { speed: 3, dashing: false, activity: "none", carrying: false, connected: false },
    ];
    let frame = 0;
    const firstEvents = rigs.map((rig) => rig.update(1 / 60, inputs[0] as ChefDriveInput));
    const run = (frames: number): void => {
      for (let i = 0; i < frames; i += 1, frame += 1) {
        const given = inputs[Math.floor(frame / 40) % inputs.length] as ChefDriveInput;
        rigs.forEach((rig, r) => {
          if (frame % 50 === r) rig.play(CHEF_GESTURES[frame % CHEF_GESTURES.length] ?? "serve");
          if (frame % 70 === r) rig.setFacing(frame * 0.37);
          if (frame % 90 === r) rig.setSlot(((frame / 90) % 4) as 0 | 1 | 2 | 3);
          const events = rig.update(frame % 3 === 0 ? 1 / 30 : 1 / 60, given);
          expect(events).toBe(firstEvents[r]);
        });
      }
    };
    run(inputs.length * 40); // warm-up: every code path has run
    tally.counts.clear();
    countingTypedArrays(() => run(inputs.length * 40 * 2));
    expect(Object.fromEntries(tally.counts)).toEqual({});
    kit.dispose();
  });
});
