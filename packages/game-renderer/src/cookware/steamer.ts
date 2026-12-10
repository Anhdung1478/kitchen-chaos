import type { BufferGeometry, Object3D } from "three";
import { Mesh } from "three";
import { bakeParts, type PartSpec } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { FOOD, PALETTE } from "../style/palette.js";
import { combine, lighten, modelMesh, paintedLathe } from "./common.js";
import { markDynamic } from "../meta.js";
import { createLiquidMesh, type LiquidShape } from "./liquid.js";

export const STEAMER_ANCHORS = {
  // The brief had (+-0.08, 0.03, 0.02); both moved right so the opened lid (which covers x < -0.06) leaves them in view.
  contents: [
    [0.12, 0.03, 0],
    [0, 0.03, 0],
  ],
  contentScale: 0.65,
  fx: [0.1, 0.22, 0],
  ring: [0, 0.75, 0],
} as const;

/** A thin water disc just above the floor: it shows between the slats and nowhere else. */
export const STEAMER_LIQUID: LiquidShape = {
  radius: 0.236,
  height: 0.004,
  y: 0.0215,
  waterOnly: true,
};

const RIM_Y = 0.162;
/**
 * Open: the lid leans from the left rim down to the counter, 35 degrees, its left edge 0.275 past the rim; it covers
 * nothing right of x = -0.059. Closed: centred on the basket, flat.
 */
const LID_OPEN = { hingeX: -0.26, lift: (35 * Math.PI) / 180, overhang: 0.275 } as const;
const SLAT_XS = [-0.17, -0.085, 0, 0.085, 0.17] as const;

/** Bamboo basket with weave bands, a slatted floor and a lid leaning ajar. */
export function steamerGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("cookware:steamer", () => {
    const bamboo = FOOD.rice.raw;
    const weave = lighten(PALETTE.woodDark, 0.3);
    const basket = paintedLathe(
      [
        { r: 0.24, y: 0, color: bamboo },
        { r: 0.26, y: 0.005, color: bamboo },
        { r: 0.26, y: 0.16, color: bamboo },
        { r: 0.245, y: 0.16, color: bamboo },
        { r: 0.245, y: 0.02, color: bamboo },
        { r: 0, y: 0.02, color: bamboo },
      ],
      24,
    );
    const fittings = bakeParts([
      ...([0.04, 0.12] as const).map((y): PartSpec => ({
        shape: {
          kind: "torus",
          radius: 0.262,
          tube: 0.012,
          radialSegments: 6,
          tubularSegments: 24,
        },
        color: weave,
        position: [0, y, 0],
        rotation: [Math.PI / 2, 0, 0],
      })),
      ...SLAT_XS.map((x): PartSpec => {
        const length = 2 * Math.sqrt(0.25 ** 2 - x ** 2);
        return {
          shape: { kind: "roundedBox", size: [0.05, 0.01, length], radius: 0.004, segments: 1 },
          color: weave,
          position: [x, 0.025, 0],
        };
      }),
    ]);

    return combine([basket, fittings]);
  });
}

/** The lid, baked about its own centre with its bottom plane at y 0. */
export function steamerLidGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("cookware:steamer-lid", () => {
    const colour = lighten(FOOD.rice.raw, 0.1);
    return combine([
      paintedLathe(
        [
          { r: 0, y: 0, color: colour },
          { r: 0.26, y: 0, color: colour },
          { r: 0.25, y: 0.02, color: colour },
          { r: 0.12, y: 0.07, color: colour },
          { r: 0, y: 0.08, color: colour },
        ],
        24,
      ),
      bakeParts([
        {
          shape: {
            kind: "torus",
            radius: 0.03,
            tube: 0.012,
            radialSegments: 6,
            tubularSegments: 12,
          },
          color: PALETTE.woodDark,
          position: [0, 0.088, 0],
          rotation: [Math.PI / 2, 0, 0],
        },
      ]),
    ]);
  });
}

/** Closes the lid over the basket (hiding the contents) or leans it aside again. A no-op on models without a lid. */
export function setSteamerLid(steamer: Object3D, open: boolean): void {
  const lid = steamer.getObjectByName("lid");
  if (!lid) return;
  if (!open) {
    lid.position.set(0, RIM_Y, 0);
    lid.rotation.set(0, 0, 0);
    return;
  }
  const along = 0.26 - LID_OPEN.overhang;
  lid.position.set(
    LID_OPEN.hingeX + along * Math.cos(LID_OPEN.lift),
    RIM_Y + along * Math.sin(LID_OPEN.lift),
    0,
  );
  lid.rotation.set(0, 0, LID_OPEN.lift);
}

export function createSteamer(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const body = modelMesh(ctx, steamerGeometry(kit), kit.materials.matte, {
    family: "cookware",
    anchors: STEAMER_ANCHORS,
    footprint: [0.49, 0.27],
  });
  body.add(createLiquidMesh(kit, "steamer", STEAMER_LIQUID));
  const lid = new Mesh(steamerLidGeometry(kit), kit.materials.matte);
  lid.name = "lid";
  lid.castShadow = true;
  lid.receiveShadow = true;
  markDynamic(lid);
  body.add(lid);
  setSteamerLid(body, true);
  return body;
}
