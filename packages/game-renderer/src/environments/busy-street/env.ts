import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import { setModelMeta } from "../../meta.js";
import type { LightPool } from "../../overlays/light-pool.js";
import type { ModelContext } from "../../registry.js";
import type { LevelLayout } from "../../types.js";
import { apronGround } from "../apron-ground.js";
import { fixtureLayoutOf } from "../fixtures.js";
import type { IsBurning } from "../lamps.js";
import { COLORS } from "./palette.js";

/** The light of this kitchen's lamps (overlays/light-pool.ts): none yet. */
export const busyStreetPools: (layout: LevelLayout, isBurning: IsBurning) => LightPool[] = () => [];

/** Plain house fronts behind the back wall, outside the grid. */
function houses(width: number): PartSpec[] {
  const count = Math.ceil(width / 3);
  return Array.from({ length: count }, (_, i): PartSpec => ({
    shape: { kind: "roundedBox", size: [2.6, 2 + (i % 3) * 0.4, 1], radius: 0.05, segments: 1 },
    color: i % 2 === 0 ? COLORS.house : COLORS.houseShade,
    position: [1.5 + i * 3, (2 + (i % 3) * 0.4) / 2, -1.6],
  }));
}

/** The street round the kitchen, a placeholder: the ground and a row of blocks for houses. */
export function createBusyStreetEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const layout = ctx.variant.layout ?? fixtureLayoutOf("busy-street");
  const root = new Group();
  root.name = ctx.key;
  const fronts = new Mesh(
    kit.geometries.get(`env:busy-street|${layout.width}|houses`, () =>
      bakeParts(houses(layout.width)),
    ),
    kit.materials.matte,
  );
  fronts.name = "env-houses";
  root.add(apronGround(kit, layout), fronts);
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
