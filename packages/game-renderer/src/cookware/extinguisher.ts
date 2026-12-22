import type { BufferGeometry, Object3D } from "three";
import { bakeParts, type PartSpec } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import type { Vec3 } from "../types.js";
import { modelMesh } from "./common.js";

/** Nozzle: a cone at (0.1, 0.3, 0.12) pointing forward and a little down. */
const NOZZLE = { centre: [0.1, 0.3, 0.12], length: 0.07, tilt: 0.35 } as const;
const AIM: Vec3 = [0, -Math.sin(NOZZLE.tilt), Math.cos(NOZZLE.tilt)];

const NOZZLE_TIP: Vec3 = [
  NOZZLE.centre[0] + (AIM[0] * NOZZLE.length) / 2,
  NOZZLE.centre[1] + (AIM[1] * NOZZLE.length) / 2,
  NOZZLE.centre[2] + (AIM[2] * NOZZLE.length) / 2,
];
const HOSE_END: Vec3 = [
  NOZZLE.centre[0] - (AIM[0] * NOZZLE.length) / 2,
  NOZZLE.centre[1] - (AIM[1] * NOZZLE.length) / 2,
  NOZZLE.centre[2] - (AIM[2] * NOZZLE.length) / 2,
];

export const EXTINGUISHER_ANCHORS = { fx: NOZZLE_TIP } as const;

/**
 * Red body on an ink foot, a white label, a gold collar, a steel valve with a lever, and a hose to a nozzle. The body
 * ends at y 0.385, so the collar (0.363 to 0.413) rings its shoulder and the valve stands above it.
 */
export function extinguisherGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("item:extinguisher", () => {
    const parts: PartSpec[] = [
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.095,
          radiusBottom: 0.095,
          height: 0.06,
          radialSegments: 16,
        },
        color: PALETTE.ink,
        position: [0, 0.03, 0],
      },
      {
        shape: { kind: "capsule", radius: 0.11, length: 0.16, radialSegments: 16 },
        color: PALETTE.red,
        position: [0, 0.195, 0],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.112,
          radiusBottom: 0.112,
          height: 0.09,
          radialSegments: 16,
        },
        color: PALETTE.white,
        position: [0, 0.22, 0],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.062,
          radiusBottom: 0.066,
          height: 0.05,
          radialSegments: 12,
        },
        color: PALETTE.gold,
        position: [0, 0.388, 0],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.032,
          radiusBottom: 0.032,
          height: 0.05,
          radialSegments: 12,
        },
        color: PALETTE.steel,
        position: [0, 0.435, 0],
      },
      {
        shape: { kind: "roundedBox", size: [0.12, 0.02, 0.03], radius: 0.008, segments: 1 },
        color: PALETTE.ink,
        position: [-0.02, 0.462, 0],
      },
      {
        shape: {
          kind: "tube",
          points: [[0.03, 0.435, 0], [0.08, 0.425, 0.03], [0.11, 0.37, 0.06], HOSE_END],
          radius: 0.012,
          tubularSegments: 16,
          radialSegments: 6,
        },
        color: PALETTE.ink,
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.006,
          radiusBottom: 0.03,
          height: NOZZLE.length,
          radialSegments: 10,
        },
        color: PALETTE.ink,
        position: [...NOZZLE.centre],
        rotation: [Math.PI / 2 + NOZZLE.tilt, 0, 0],
      },
    ];
    return bakeParts(parts);
  });
}

export function createExtinguisher(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  return modelMesh(ctx, extinguisherGeometry(kit), kit.materials.glossy, {
    family: "item",
    anchors: EXTINGUISHER_ANCHORS,
    footprint: [0.13, 0.155],
  });
}
