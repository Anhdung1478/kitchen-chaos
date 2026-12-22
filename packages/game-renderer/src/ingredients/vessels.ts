import type { BufferGeometry } from "three";
import { paintedLathe } from "../cookware/common";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bakeParts, type PartSpec } from "../geometry";
import type { RendererKit } from "../kit";
import { CHEF_STYLES, PALETTE } from "../style/palette";
import type { ColorValue } from "../types";

/** A small blue bowl with a white line round it, for the heap of cooked rice (0.14 wide at a height of 0.1). */
export function riceBowl(kit: RendererKit): BufferGeometry {
  const [blue, white] = [CHEF_STYLES.blueberry.hat, PALETTE.white];
  return kit.geometries.get("ingredient:vessel:bowl", () =>
    paintedLathe(
      [
        { r: 0.1, y: 0, color: blue },
        { r: 0.125, y: 0.006, color: blue },
        { r: 0.158, y: 0.05, color: blue },
        { r: 0.163, y: 0.066, color: blue },
        { r: 0.1631, y: 0.0665, color: white },
        { r: 0.167, y: 0.083, color: white },
        { r: 0.1671, y: 0.0835, color: blue },
        { r: 0.176, y: 0.122, color: blue },
        { r: 0.162, y: 0.122, color: blue },
        { r: 0.1615, y: 0.121, color: white },
        { r: 0.14, y: 0.07, color: white },
      ],
      24,
    ),
  );
}

/** What a small pot is painted with: its wall and its rim. */
export interface PotPaint {
  readonly wall: ColorValue;
  readonly rim: ColorValue;
}
/** The kitchen's red enamel, for clear soup, and a dark iron pot for what is thick. */
export const ENAMEL: PotPaint = { wall: PALETTE.red, rim: PALETTE.cream };
export const IRON: PotPaint = { wall: PALETTE.ink, rim: PALETTE.panSteel };

/**
 * A low pot with two handles at the size of what it holds: a surface 0.2 wide at a height of 0.05. `floor` is the colour
 * seen round the edge of what is in it.
 */
export function smallPot(
  kit: RendererKit,
  name: string,
  paint: PotPaint,
  floor: ColorValue,
  more: readonly PartSpec[] = [],
): BufferGeometry {
  return kit.geometries.get(`ingredient:vessel:pot:${name}`, () => {
    const wall = paintedLathe(
      [
        { r: 0.17, y: 0, color: paint.wall },
        { r: 0.205, y: 0.012, color: paint.wall },
        { r: 0.212, y: 0.085, color: paint.wall },
        { r: 0.224, y: 0.095, color: paint.rim },
        { r: 0.2, y: 0.095, color: paint.rim },
        { r: 0.198, y: 0.04, color: paint.rim },
      ],
      24,
    );
    const rest = bakeParts([
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.199,
          radiusBottom: 0.199,
          height: 0.005,
          radialSegments: 24,
        },
        color: floor,
        position: [0, 0.035, 0],
      },
      ...[1, -1].map((side): PartSpec => ({
        shape: {
          kind: "torus",
          radius: 0.038,
          tube: 0.014,
          arc: Math.PI,
          radialSegments: 5,
          tubularSegments: 6,
        },
        color: PALETTE.steelDark,
        position: [side * 0.197, 0.07, 0],
        rotation: [Math.PI / 2, 0, (-side * Math.PI) / 2],
      })),
      ...more,
    ]);
    const merged = mergeGeometries([wall, rest], false);
    if (!merged) throw new Error("the pot cannot be merged");
    wall.dispose();
    rest.dispose();
    return merged;
  });
}
