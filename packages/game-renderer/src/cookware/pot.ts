import type { BufferGeometry, Object3D } from "three";
import { bakeParts } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import { combine, modelMesh, paintedLathe } from "./common.js";
import { createLiquidMesh, type LiquidShape } from "./liquid.js";

const HANDLE_X = 0.3;
const HANDLE_Y = 0.22;

export const POT_ANCHORS = {
  contents: [
    [0.08, 0.2, 0.08],
    [-0.08, 0.2, 0.08],
    [0.08, 0.2, -0.08],
    [-0.08, 0.2, -0.08],
  ],
  contentScale: 0.55,
  liquidRadius: 0.25,
  liquidY: 0.2,
  fx: [0, 0.3, 0],
  ring: [0, 0.75, 0],
} as const;

export const POT_LIQUID: LiquidShape = { radius: 0.255, height: 0.01, y: POT_ANCHORS.liquidY };

/** Red enamel outside, cream rim and inside, an ink foot ring and two steel side handles. */
export function potGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("cookware:pot", () => {
    const body = paintedLathe(
      [
        { r: 0.2, y: 0, color: PALETTE.red },
        { r: 0.27, y: 0.02, color: PALETTE.red },
        { r: 0.28, y: 0.25, color: PALETTE.red },
        { r: 0.3, y: 0.27, color: PALETTE.cream },
        { r: 0.265, y: 0.27, color: PALETTE.cream },
        { r: 0.255, y: 0.04, color: PALETTE.cream },
        { r: 0, y: 0.04, color: PALETTE.cream },
      ],
      24,
    );
    const fittings = bakeParts([
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.272,
          radiusBottom: 0.272,
          height: 0.03,
          radialSegments: 24,
        },
        color: PALETTE.ink,
        position: [0, 0.015, 0],
      },
      ...([1, -1] as const).map((side) => ({
        shape: {
          kind: "torus",
          radius: 0.05,
          tube: 0.018,
          arc: Math.PI,
          tubularSegments: 12,
        } as const,
        color: PALETTE.steelDark,
        position: [side * HANDLE_X, HANDLE_Y, 0] as const,
        rotation: [0, 0, (-side * Math.PI) / 2] as const,
      })),
    ]);
    return combine([body, fittings]);
  });
}

export function createPot(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const body = modelMesh(ctx, potGeometry(kit), kit.materials.glossy, {
    family: "cookware",
    anchors: POT_ANCHORS,
    footprint: [0.37, 0.3],
  });
  body.add(createLiquidMesh(kit, "pot", POT_LIQUID));
  return body;
}
