import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import { placeGroup } from "../helpers";

/** The squares of the curry block that melt in a pot. */

const C = FOOD["curry-block"];

const SEGMENT = { size: [0.098, 0.036, 0.098] } as const;

/** Three squares of the block, half melted, that stand out of the sauce at `y`. */
export function meltingSquares(y: number, scale = 1): PartSpec[] {
  return (
    [
      [-0.12, 0.04, 0.4],
      [0.085, -0.1, -0.35],
      [0.085, 0.105, 0.9],
    ] as const
  ).flatMap(([x, z, turn]) =>
    placeGroup(
      [
        {
          shape: { kind: "roundedBox", size: SEGMENT.size, radius: 0.017 },
          color: C.raw,
          scale: 0.75 * scale,
        },
      ],
      [0.3, turn, 0.15],
      [x * scale, y, z * scale],
    ),
  );
}
