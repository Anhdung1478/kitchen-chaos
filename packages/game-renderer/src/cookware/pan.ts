import type { BufferGeometry, Object3D } from "three";
import { bakeParts } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import { combine, lighten, modelMesh, paintedLathe } from "./common.js";
import { createLiquidMesh, type LiquidShape } from "./liquid.js";

/** The whole pan moves left so the bounding box is about [-0.42, 0.46]: the handle balances the body. */
const SHIFT_X = -0.12;

export const PAN_ANCHORS = {
  contents: [[-0.12, 0.03, 0]],
  contentScale: 0.75,
  liquidRadius: 0.25,
  liquidY: 0.022,
  fx: [-0.12, 0.1, 0],
  ring: [-0.12, 0.6, 0],
} as const;

export const PAN_LIQUID: LiquidShape = { radius: 0.25, height: 0.006, y: PAN_ANCHORS.liquidY };

/**
 * Dark steel outside, a light steel rim, a mid-steel inside (lighter towards the middle) so the pan reads as metal and
 * burnt food stays the darkest thing in it, and a wooden handle.
 */
export function panGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("cookware:pan", () => {
    const inside = PALETTE.panSteel;
    const body = paintedLathe(
      [
        { r: 0.2, y: 0, color: PALETTE.steelDark },
        { r: 0.27, y: 0.015, color: PALETTE.steelDark },
        { r: 0.298, y: 0.066, color: PALETTE.steelDark },
        { r: 0.3, y: 0.07, color: PALETTE.steel },
        { r: 0.285, y: 0.075, color: PALETTE.steel },
        { r: 0.281, y: 0.07, color: inside },
        { r: 0.25, y: 0.02, color: inside },
        { r: 0, y: 0.02, color: lighten(inside, 0.15) },
      ],
      24,
    );
    const handle = bakeParts([
      {
        shape: { kind: "roundedBox", size: [0.3, 0.04, 0.06], radius: 0.02, segments: 2 },
        color: PALETTE.woodDark,
        position: [0.43, 0.05, 0],
      },
    ]);
    const merged = combine([body, handle]);
    merged.translate(SHIFT_X, 0, 0);
    return merged;
  });
}

export function createPan(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const body = modelMesh(ctx, panGeometry(kit), kit.materials.satin, {
    family: "cookware",
    anchors: PAN_ANCHORS,
    footprint: [0.46, 0.3],
  });
  const liquid = createLiquidMesh(kit, "pan", PAN_LIQUID);
  liquid.position.x = SHIFT_X;
  body.add(liquid);
  return body;
}
