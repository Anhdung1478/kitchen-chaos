import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { HazardId } from "../../keys.js";
import { setModelMeta } from "../../meta.js";
import type { ModelContext, ModelRegistry } from "../../registry.js";
import { createVolcanoRimEnv } from "./env.js";
import { COLORS } from "./palette.js";

/*
 * Plain block models. Each stands on its origin and is one mesh per material, so that movers.ts can instance it. The
 * flames of a floor fire are no part of the model: they are the effect loop "flames" (fx/), started by the client.
 */
const HAZARDS: Readonly<Record<HazardId, { lit: boolean; parts: () => PartSpec[] }>> = {
  ember: {
    lit: true,
    parts: () => [
      {
        shape: { kind: "sphere", radius: 0.16, widthSegments: 8, heightSegments: 6 },
        color: COLORS.cinder,
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.01,
          radiusBottom: 0.09,
          height: 0.4,
          radialSegments: 6,
        },
        color: COLORS.trail,
        position: [0, 0.28, 0],
      },
    ],
  },
  // A ring and a disc inside it: it reads as a shape, not only as a colour.
  shadow: {
    lit: true,
    parts: () => [
      {
        shape: { kind: "torus", radius: 0.42, tube: 0.025, radialSegments: 4, tubularSegments: 20 },
        color: COLORS.shadow,
        rotation: [Math.PI / 2, 0, 0],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.28,
          radiusBottom: 0.28,
          height: 0.01,
          radialSegments: 16,
        },
        color: COLORS.shadow,
      },
    ],
  },
  "floor-fire": {
    lit: false,
    parts: () => [
      {
        shape: { kind: "roundedBox", size: [0.94, 0.03, 0.94], radius: 0.01, segments: 1 },
        color: COLORS.scorched,
        position: [0, 0.015, 0],
      },
      ...[
        [-0.2, -0.15],
        [0.22, 0.05],
        [-0.05, 0.24],
      ].map(([x = 0, z = 0]): PartSpec => ({
        shape: { kind: "roundedBox", size: [0.14, 0.08, 0.14], radius: 0.02, segments: 1 },
        color: COLORS.cinder,
        position: [x, 0.05, z],
      })),
    ],
  },
};

function hazard(ctx: ModelContext, id: HazardId): Object3D {
  const { lit, parts } = HAZARDS[id];
  const root = new Group();
  root.name = ctx.key;
  const mesh = new Mesh(
    ctx.kit.geometries.get(`hazard:${id}`, () => bakeParts(parts())),
    lit ? ctx.kit.materials.unlit : ctx.kit.materials.matte,
  );
  mesh.name = id;
  root.add(mesh);
  setModelMeta(root, {
    key: ctx.key,
    family: "hazard",
    blockout: false,
    anchors: {},
    footprint: [0.5, 0.5],
  });
  return root;
}

/** "env:volcano-rim" (fresh for each layout) and "hazard:*". */
export function registerVolcanoRim(registry: ModelRegistry): void {
  registry.register("env:volcano-rim", createVolcanoRimEnv, { replace: true, mode: "fresh" });
  for (const id of ["ember", "shadow", "floor-fire"] as const) {
    registry.register(`hazard:${id}`, (ctx) => hazard(ctx, id), {
      replace: true,
      mode: "template",
    });
  }
}
