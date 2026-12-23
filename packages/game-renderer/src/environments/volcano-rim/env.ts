import { Group, Mesh, PlaneGeometry, type Object3D } from "three";
import { bakeParts } from "../../geometry.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import type { LightPool } from "../../overlays/light-pool.js";
import type { ModelContext } from "../../registry.js";
import type { LevelLayout } from "../../types.js";
import { fixtureLayoutOf } from "../fixtures.js";
import type { IsBurning } from "../lamps.js";
import { COLORS } from "./palette.js";

/** The light of this kitchen's lamps (overlays/light-pool.ts): none yet. */
export const volcanoRimPools: (layout: LevelLayout, isBurning: IsBurning) => LightPool[] = () => [];

/** The lava plane (below the floor), and the cone behind the kitchen. */
export const VOLCANO = {
  lava: { y: -0.3, size: 80 },
  cone: { radius: 4, height: 4, behind: 6 },
} as const;

/**
 * The crater round the kitchen, a placeholder: a flat lava plane, a cone behind and a glow on its top. The glow is the
 * dynamic mesh "cone-glow": movers.ts swells it with the rumble.
 */
export function createVolcanoRimEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const layout = ctx.variant.layout ?? fixtureLayoutOf("volcano-rim");
  const { width, height } = layout;
  const { lava, cone } = VOLCANO;
  const root = new Group();
  root.name = ctx.key;
  const pool = new Mesh(
    kit.geometries.get(`env:volcano-rim|${width}x${height}|lava`, () =>
      bakeParts([
        {
          shape: { kind: "geometry", geometry: new PlaneGeometry(lava.size, lava.size) },
          color: COLORS.lava,
          rotation: [-Math.PI / 2, 0, 0],
          position: [width / 2, lava.y, height / 2],
        },
      ]),
    ),
    kit.materials.unlit,
  );
  pool.name = "env-lava";
  const mountain = new Mesh(
    kit.geometries.get(`env:volcano-rim|${width}|cone`, () =>
      bakeParts([
        {
          shape: {
            kind: "cylinder",
            radiusTop: 0.8,
            radiusBottom: cone.radius,
            height: cone.height,
            radialSegments: 12,
          },
          color: COLORS.cone,
          position: [width / 2, cone.height / 2 + lava.y, -cone.behind],
        },
      ]),
    ),
    kit.materials.matte,
  );
  mountain.name = "env-cone";
  const glow = new Mesh(
    kit.geometries.get("env:volcano-rim|glow", () =>
      bakeParts([
        {
          shape: { kind: "sphere", radius: 0.7, widthSegments: 10, heightSegments: 6 },
          color: COLORS.glow,
        },
      ]),
    ),
    kit.materials.unlit,
  );
  glow.name = "cone-glow";
  glow.position.set(width / 2, cone.height + lava.y, -cone.behind);
  markDynamic(glow);
  root.add(pool, mountain, glow);
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
