import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { setModelMeta } from "../../meta.js";
import type { ModelContext } from "../../registry.js";
import { panGeometry } from "../../cookware/pan.js";
import type { LevelLayout } from "../../types.js";
import { layoutFromAscii } from "../ascii-layout.js";
import { LEVEL_FIXTURES } from "../fixtures.js";
import { lawnParts } from "./garden-parts.js";
import { outsideProps } from "./outside-parts.js";
import { RAIL_Z, WALL, jarParts, paneParts, railParts, wallMatteParts } from "./wall-parts.js";
import { wallTops } from "./wall-top-parts.js";

/** The two hanging pans: the pan lathe scaled down and turned to hang by its handle from the bar. */
const PANS = {
  scale: 0.7,
  offsets: [-0.55, 0.05] as const,
  yaw: [0, Math.PI / 2, Math.PI / 2] as const,
};

function layer(
  kit: RendererKit,
  layout: LevelLayout,
  name: string,
  material: Material,
  parts: () => readonly PartSpec[],
  shadow = true,
): Mesh {
  const id = `env:starter-kitchen|${layout.width}x${layout.height}|${name}`;
  const mesh = new Mesh(
    kit.geometries.get(id, () => bakeParts(parts())),
    material,
  );
  mesh.name = name;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

function placePan(geometry: BufferGeometry, tip: number, width: number, offset: number): Mesh {
  const mesh = new Mesh(geometry);
  mesh.name = "env-pan";
  mesh.scale.setScalar(PANS.scale);
  mesh.rotation.set(PANS.yaw[0], PANS.yaw[1], PANS.yaw[2]);
  // The handle sits 0.05 above the pan's base, so its tip passes through the bar at RAIL_Z.
  mesh.position.set(
    (2 * width) / 3 + offset,
    WALL.railY - PANS.scale * tip,
    RAIL_Z - PANS.scale * 0.05,
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The Starter Kitchen around the play area: a cottage kitchen in a garden. An upper back wall above the row-0 walls with
 * a picture rail, a window, a jar shelf, a utensil rail with two pans and a ladle and a clock; a line of tiles between two ledges along
 * the top of every wall, with two low flower boxes at the front; outside the grid a mown
 * lawn with a flowering hedge on three sides, four trees, a picket fence, a path of stepping stones and a picnic table,
 * and by the walls two potted plants, a crate stack and a mop bucket. Baked by material; no animation.
 */
export function createStarterEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const fixture = LEVEL_FIXTURES["starter-kitchen"];
  const layout =
    ctx.variant.layout ?? layoutFromAscii("starter-kitchen", fixture.rows, fixture.crates);
  const { width } = layout;
  const root = new Group();
  root.name = ctx.key;
  const lawn = layer(
    kit,
    layout,
    "env-ground",
    kit.materials.matte,
    () => lawnParts(layout),
    false,
  );
  root.add(
    lawn,
    layer(kit, layout, "env-wall", kit.materials.matte, () => wallMatteParts(width)),
    ...[...outsideProps(layout), ...wallTops(layout)].map((prop) =>
      layer(kit, layout, prop.name, kit.materials.matte, () => prop.parts),
    ),
    layer(kit, layout, "env-jars", kit.materials.glossy, () => jarParts(width)),
    layer(kit, layout, "env-rail", kit.materials.satin, () => railParts(width)),
    layer(kit, layout, "env-panes", kit.materials.unlit, () => paneParts(width), false),
  );
  const pan = panGeometry(kit);
  pan.computeBoundingBox();
  const tip = pan.boundingBox?.max.x ?? 0;
  for (const offset of PANS.offsets) {
    const mesh = placePan(pan, tip, width, offset);
    mesh.material = kit.materials.satin;
    root.add(mesh);
  }
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
