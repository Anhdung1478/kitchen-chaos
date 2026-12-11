import type { Object3D } from "three";
import type { PartSpec } from "../geometry.js";
import { placeGroup } from "../ingredients/helpers.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { FOOD, PALETTE } from "../style/palette.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";
import { lighten } from "./shared.js";

export const BOARD_ANCHORS = {
  top: [-0.04, 0.66, 0],
  ring: [0, 1.15, 0],
  fx: [-0.04, 0.68, 0],
} as const satisfies ModelAnchors;

const BOARD = { size: [0.62, 0.04, 0.46], x: -0.04 } as const;
/** The knife lies to the right of the board, pointing to the back, its handle towards the cook. */
const KNIFE = { at: [0.39, COUNTER.top, -0.06], yaw: Math.PI / 2 + 0.18 } as const;

/** A knife along +x from its origin: the blade forward, the handle behind. */
function knifeParts(): { blade: PartSpec[]; handle: PartSpec[] } {
  const blade: PartSpec = {
    shape: {
      kind: "extrude",
      outline: [
        [0, -0.025],
        [0.15, -0.025],
        [0.2, -0.01],
        [0.22, 0.025],
        [0, 0.025],
      ],
      depth: 0.008,
    },
    color: PALETTE.steel,
    // Lying flat: the extrusion points up, the outline's y runs along -z.
    rotation: [-Math.PI / 2, 0, 0],
  };
  const handle: PartSpec = {
    shape: { kind: "roundedBox", size: [0.1, 0.025, 0.03], radius: 0.008, segments: 1 },
    color: PALETTE.woodDark,
    position: [-0.05, 0.0125, 0],
  };
  const place = (parts: PartSpec[]): PartSpec[] => placeGroup(parts, [0, KNIFE.yaw, 0], KNIFE.at);
  return { blade: place([blade]), handle: place([handle]) };
}

/** The counter with a light wooden cutting board on it and a knife beside it. */
export function createBoard(ctx: ModelContext): Object3D {
  const knife = knifeParts();
  return counterStation(ctx, {
    type: "board",
    anchors: BOARD_ANCHORS,
    details: () => [
      {
        shape: { kind: "roundedBox", size: BOARD.size, radius: 0.02, segments: 1 },
        color: lighten(FOOD.bread.raw, 0.2),
        position: [BOARD.x, COUNTER.top + BOARD.size[1] / 2, 0],
      },
      ...knife.handle,
    ],
    layers: [{ name: "knife", material: "satin", outline: false, parts: () => knife.blade }],
  });
}
