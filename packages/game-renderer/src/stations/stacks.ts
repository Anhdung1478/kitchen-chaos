import type { Object3D } from "three";
import { createPile, setStackCounts } from "../cookware/stacks.js";
import type { PartSpec } from "../geometry.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";

export const STACK_STATION_ANCHORS = {
  /** Where the stack stands: its last dish, once it has food in it, is an item on the station and must not move. */
  top: [0, 0.62, 0.04],
  ring: [0, 1.15, 0],
} as const satisfies ModelAnchors;

export const STACK_STATIONS = {
  /** The plate rack stands taller than the bowl rack, so the two read apart even when empty. */
  plate: { capacity: 10, count: 4, rack: 0.42 },
  bowl: { capacity: 8, count: 3, rack: 0.27 },
  /** Where the stack stands: a little forward, clear of the rack. */
  z: STACK_STATION_ANCHORS.top[2],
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
      const only = (n: number) =>
        kind === "plate" ? { plates: n, bowls: 0 } : { plates: 0, bowls: n };
      const stack = createPile(ctx.kit, { dirty: false, ...only(spec.capacity) });
      stack.position.set(0, COUNTER.top, STACK_STATIONS.z);
      setStackCounts(stack, only(spec.count));
      return [stack];
    },
  });
}
