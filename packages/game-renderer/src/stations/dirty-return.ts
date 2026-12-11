import { Group, PlaneGeometry, type Object3D } from "three";
import { createStackMesh, setStackCounts } from "../cookware/stacks.js";
import type { PartSpec } from "../geometry.js";
import { markDynamic, type ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";
import { darken, roundedRect } from "./shared.js";

export const DIRTY_RETURN_ANCHORS = {
  top: [0, 0.66, 0.12],
  ring: [0, 1.15, 0],
} as const satisfies ModelAnchors;

export const DIRTY_RETURN = {
  frame: { width: 0.7, height: 0.5, hole: [0.5, 0.34], depth: 0.08, z: -0.38 },
  tray: { size: [0.8, 0.03, 0.5], z: 0.12 },
  capacity: { plates: 10, bowls: 8 },
} as const;

/** The hatch the dirty dishes come back through: a steel frame round a dark opening hung with three flaps. */
function hatchParts(): { frame: PartSpec[]; inside: PartSpec[] } {
  const { width, height, hole, depth, z } = DIRTY_RETURN.frame;
  const centreY = COUNTER.top + height / 2;
  const back = z - depth / 2;
  const flapWidth = hole[0] / 3 - 0.008;
  const flapHeight = hole[1] - 0.06;
  return {
    frame: [
      {
        shape: {
          kind: "extrude",
          outline: roundedRect(width, height, 0.05, 3),
          holes: [roundedRect(hole[0], hole[1], 0.025, 2)],
          depth,
        },
        color: darken(PALETTE.steel, 0.2),
        position: [0, centreY, back],
      },
    ],
    inside: [
      {
        shape: { kind: "geometry", geometry: new PlaneGeometry(hole[0], hole[1]) },
        color: PALETTE.ink,
        position: [0, centreY, back + 0.01],
      },
      ...[-1, 0, 1].map((i): PartSpec => ({
        shape: {
          kind: "roundedBox",
          size: [flapWidth, flapHeight, 0.008],
          radius: 0.003,
          segments: 1,
        },
        color: PALETTE.steelDark,
        position: [
          i * (hole[0] / 3),
          centreY + hole[1] / 2 - flapHeight / 2,
          back + depth / 2 + 0.01 * i,
        ],
      })),
    ],
  };
}

/** The counter with a hatch at the back and a drip tray in front, where the dirty plates and bowls pile up. */
export function createDirtyReturn(ctx: ModelContext): Object3D {
  const { tray, capacity } = DIRTY_RETURN;
  const hatch = hatchParts();
  return counterStation(ctx, {
    type: "dirty-return",
    anchors: DIRTY_RETURN_ANCHORS,
    bodyExtras: () => hatch.frame,
    details: () => [
      ...hatch.inside,
      {
        shape: { kind: "roundedBox", size: tray.size, radius: 0.01, segments: 1 },
        color: PALETTE.steel,
        position: [0, COUNTER.top + tray.size[1] / 2, tray.z],
      },
    ],
    extras: () => {
      const pile = new Group();
      pile.name = "return-dishes";
      pile.position.set(0, COUNTER.top + tray.size[1], tray.z);
      pile.add(
        createStackMesh(ctx.kit, "plate", true, capacity.plates, 0.03),
        createStackMesh(ctx.kit, "bowl", true, capacity.bowls, 0.06),
      );
      setStackCounts(pile, { plates: 0, bowls: 0 });
      markDynamic(pile);
      return [pile];
    },
  });
}
