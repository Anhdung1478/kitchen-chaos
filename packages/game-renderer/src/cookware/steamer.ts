import type { BufferGeometry, Object3D } from "three";
import { bakeParts, transformed, type PartSpec } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { FOOD, PALETTE } from "../style/palette.js";
import { combine, lighten, modelMesh, paintedLathe } from "./common.js";
import { createLiquidMesh, type LiquidShape } from "./liquid.js";

export const STEAMER_ANCHORS = {
  contents: [
    [0.08, 0.03, 0.02],
    [-0.08, 0.03, 0.02],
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

/** The lid is hinged at the left rim and propped open on its right edge, so the contents stay in view. */
const LID = { hingeX: -0.26, rimY: 0.162, lift: (22 * Math.PI) / 180, overhang: 0.2 } as const;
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

    // The lid is baked around its own centre, moved so its left edge hangs `overhang` past the hinge, then tilted.
    const lidCentre = 0.26 - LID.overhang;
    const lid = combine([
      paintedLathe(
        [
          { r: 0, y: 0, color: lighten(bamboo, 0.1) },
          { r: 0.26, y: 0, color: lighten(bamboo, 0.1) },
          { r: 0.25, y: 0.02, color: lighten(bamboo, 0.1) },
          { r: 0.12, y: 0.07, color: lighten(bamboo, 0.1) },
          { r: 0, y: 0.08, color: lighten(bamboo, 0.1) },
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
    lid.translate(lidCentre, 0, 0);
    const placedLid = transformed(lid, {
      position: [LID.hingeX, LID.rimY, 0],
      rotation: [0, 0, LID.lift],
    });
    lid.dispose();
    return combine([basket, fittings, placedLid]);
  });
}

export function createSteamer(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const body = modelMesh(ctx, steamerGeometry(kit), kit.materials.matte, {
    family: "cookware",
    anchors: STEAMER_ANCHORS,
    footprint: [0.445, 0.27],
  });
  body.add(createLiquidMesh(kit, "steamer", STEAMER_LIQUID));
  return body;
}
