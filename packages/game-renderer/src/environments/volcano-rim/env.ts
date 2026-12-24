import { Group, Mesh, type Material, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import { createGlowSprites } from "../../overlays/glow.js";
import type { ModelContext } from "../../registry.js";
import type { LevelLayout } from "../../types.js";
import { ownWithObject } from "../env-lifecycle.js";
import { fixtureLayoutOf } from "../fixtures.js";
import { coneHalo, createCone, createConeGlow } from "./cone.js";
import { lampGlassParts, lampGlows, lampParts } from "./lamps.js";
import { createLava } from "./lava.js";
import { boulderParts, columnParts, crackParts } from "./rocks.js";
import { ringPlan, SIDES } from "./ring.js";
import { createStones } from "./stones.js";

export { volcanoRimPools } from "./lamps.js";

function layer(
  kit: RendererKit,
  layout: LevelLayout,
  name: string,
  material: Material,
  parts: readonly PartSpec[],
): Mesh[] {
  if (parts.length === 0) return [];
  // Where the floor, the walls and the lava lie decides what stands where, so the tiles are part of the name.
  const tiles = layout.tiles.join();
  const mesh = new Mesh(
    kit.geometries.get(`env:volcano-rim|${layout.width}|${tiles}|${name}`, () => bakeParts(parts)),
    material,
  );
  mesh.name = name;
  return [mesh];
}

/**
 * The crater round the kitchen: the moving lava under and round it, the cone behind with its crater and streams,
 * basalt columns out in the lava, boulders, loose stones and cream lanterns on the wall, and thin cracks in the floor.
 * Live parts: the lava, and what movers.ts drives in an eruption, "cone-glow", the first of "env-halos" and "env-stones".
 */
export function createVolcanoRimEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const layout = ctx.variant.layout ?? fixtureLayoutOf("volcano-rim");
  const { matte, unlit } = kit.materials;
  const root = new Group();
  root.name = ctx.key;
  const lava = createLava(kit, layout);
  ownWithObject(kit, lava.mesh, { dispose: () => lava.dispose() });
  const { lamps, boulders } = ringPlan(layout);
  const columns = columnParts(layout);
  const halos = createGlowSprites(kit, [coneHalo(layout), ...lampGlows(lamps)]);
  halos.name = "env-halos";
  // The cone's grows: no bounding sphere to keep up to date.
  halos.frustumCulled = false;
  markDynamic(halos);
  root.add(
    lava.mesh,
    ...createCone(kit, layout),
    createConeGlow(kit, layout),
    // A mesh for each side of the kitchen, so that none reaches over the play field; the level merges them.
    ...SIDES.flatMap((side) => {
      const own = lamps.filter((l) => l.side === side);
      return [
        ...layer(kit, layout, `env-rocks-${side}`, matte, [
          ...columns[side],
          ...boulderParts(boulders.filter((b) => b.side === side)),
          ...lampParts(own),
        ]),
        ...layer(kit, layout, `env-lamp-glass-${side}`, unlit, lampGlassParts(own)),
      ];
    }),
    ...layer(kit, layout, "env-cracks", unlit, crackParts(layout)),
    createStones(kit, layout),
    halos,
  );
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
