import type { PartSpec } from "../geometry.js";
import type { ModelSide } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import type { Vec3 } from "../types.js";
import { COUNTER } from "./counter-body.js";
import { boxFaces, type Face } from "./shared.js";

/**
 * What the sink and the dish rack share: both have a steel top at counter height, and a low lip runs round the two
 * together, open where they meet.
 */
const LIP = { inside: 0.462, outside: 0.494, height: 0.022 } as const;

/** The lip of one of the two: a low steel bar along every side but the one where the other stands. */
export function lipParts(joined: ModelSide | null): PartSpec[] {
  const { inside, outside, height } = LIP;
  const y0 = COUNTER.top - 0.002;
  const y1 = COUNTER.top + height;
  // The bars run on to the edge of the tile where the other's go on.
  const x0 = joined === "left" ? -COUNTER.half : -outside;
  const x1 = joined === "right" ? COUNTER.half : outside;
  const z0 = joined === "back" ? -COUNTER.half : -outside;
  const z1 = joined === "front" ? COUNTER.half : outside;
  // The low inner faces are left out: nobody sees them, and the outline would draw a second line along them.
  const inner: Record<ModelSide, Face> = { front: "nz", back: "pz", left: "px", right: "nx" };
  const bars: Record<ModelSide, readonly [Vec3, Vec3]> = {
    front: [
      [x0, y0, inside],
      [x1, y1, outside],
    ],
    back: [
      [x0, y0, -outside],
      [x1, y1, -inside],
    ],
    left: [
      [-outside, y0, z0],
      [-inside, y1, z1],
    ],
    right: [
      [inside, y0, z0],
      [outside, y1, z1],
    ],
  };
  return (Object.keys(bars) as ModelSide[])
    .filter((side) => side !== joined)
    .map((side) => ({
      shape: {
        kind: "geometry",
        geometry: boxFaces(
          ...bars[side],
          (["px", "nx", "py", "pz", "nz"] as const).filter((face) => face !== inner[side]),
        ),
      },
      color: PALETTE.steel,
    }));
}
