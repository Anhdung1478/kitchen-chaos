import type { Object3D } from "three";
import { createStackMesh, setStackCounts } from "../cookware/stacks.js";
import type { PartSpec } from "../geometry.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";

export const STACK_STATION_ANCHORS = {
  top: [0, 0.62, 0],
  ring: [0, 1.15, 0],
} as const satisfies ModelAnchors;

export const STACK_STATIONS = {
  /** The plate rack stands taller than the bowl rack, so the two read apart even when empty. */
  plate: { capacity: 10, step: 0.03, count: 4, rack: 0.42 },
  bowl: { capacity: 8, step: 0.045, count: 3, rack: 0.27 },
  /** Where the stack stands: a little forward, clear of the rack. */
  z: 0.04,
} as const;

const RACK = { x: 0.36, z: -0.42, post: 0.018, bar: 0.015 } as const;

/** Two posts and a top bar standing at the back. */
function rackParts(height: number): PartSpec[] {
  const postLength = height - 2 * RACK.post;
  return [
    ...[-RACK.x, RACK.x].map((x): PartSpec => ({
      shape: {
        kind: "capsule",
        radius: RACK.post,
        length: postLength,
        radialSegments: 8,
        capSegments: 2,
      },
      color: PALETTE.steel,
      position: [x, COUNTER.top + height / 2 - RACK.post, RACK.z],
    })),
    {
      shape: {
        kind: "capsule",
        radius: RACK.bar,
        length: 2 * RACK.x,
        radialSegments: 8,
        capSegments: 2,
      },
      color: PALETTE.steel,
      rotation: [0, 0, Math.PI / 2],
      position: [0, COUNTER.top + height - 2 * RACK.post, RACK.z],
    },
  ];
}

/** The counter with a steel rack at the back and a clean stack of plates or bowls (4 plates or 3 bowls at first). */
export function createStackStation(ctx: ModelContext, kind: "plate" | "bowl"): Object3D {
  const spec = STACK_STATIONS[kind];
  return counterStation(ctx, {
    type: kind === "plate" ? "plate-stack" : "bowl-stack",
    anchors: STACK_STATION_ANCHORS,
    bodyExtras: () => rackParts(spec.rack),
    extras: () => {
      const stack = createStackMesh(ctx.kit, kind, false, spec.capacity, spec.step);
      stack.position.set(0, COUNTER.top, STACK_STATIONS.z);
      setStackCounts(
        stack,
        kind === "plate" ? { plates: spec.count, bowls: 0 } : { plates: 0, bowls: spec.count },
      );
      return [stack];
    },
  });
}
