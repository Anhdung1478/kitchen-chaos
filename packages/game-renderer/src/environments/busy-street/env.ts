import { Group, Mesh, type BufferGeometry, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import { setModelMeta } from "../../meta.js";
import type { LightPool } from "../../overlays/light-pool.js";
import type { ModelContext } from "../../registry.js";
import type { LevelLayout } from "../../types.js";
import { apronGround } from "../apron-ground.js";
import { fixtureLayoutOf } from "../fixtures.js";
import type { IsBurning } from "../lamps.js";
import { TILES } from "./floor.js";
import { outerRoadParts, pavementParts, roadPaintParts } from "./ground.js";
import { houseStands } from "./houses.js";
import { bakeStands, type Stand } from "./shapes.js";
import {
  backStands,
  blossomParts,
  frontStands,
  poleStands,
  sideStands,
  wallRuns,
} from "./street-props.js";

/** The light of this kitchen's lamps (overlays/light-pool.ts): none, the sun is still up. */
export const busyStreetPools: (layout: LevelLayout, isBurning: IsBurning) => LightPool[] = () => [];

/** What the scenery depends on: two levels of one size differ in their gates and lanes. */
const layoutId = (layout: LevelLayout): string =>
  [
    `${layout.width}x${layout.height}`,
    layout.tiles.flatMap((tile, i) =>
      tile === "wall" || tile === "gate" ? [`${tile[0]}${i}`] : [],
    ),
    (layout.lanes ?? []).map((lane) => `${lane.axis}${lane.at}${lane.direction}`),
  ].join("|");

/**
 * The street round the kitchen, late in the afternoon: a row of narrow house fronts with shops, balconies and shutters
 * behind it, power poles and their cables, bicycles, a tea table, sign boards and pots on the pavement. The road goes
 * on through its gates to the end of the ground, its paint lies on it, and flowers grow on the planters of the wall
 * rows. Nothing moves, so all of it is merged into the level.
 */
export function createBusyStreetEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const layout = ctx.variant.layout ?? fixtureLayoutOf("busy-street");
  const id = layoutId(layout);
  const root = new Group();
  root.name = ctx.key;
  root.add(apronGround(kit, layout));

  const add = (name: string, build: () => BufferGeometry): void => {
    const mesh = new Mesh(
      kit.geometries.get(`env:busy-street|${id}|${name}`, build),
      kit.materials.matte,
    );
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  };
  const addParts = (name: string, parts: readonly PartSpec[]): void => {
    if (parts.length > 0) add(name, () => bakeParts(parts));
  };
  const addStands = (name: string, stands: readonly Stand[]): void => {
    if (stands.length > 0) add(name, () => bakeStands(stands));
  };

  // Each mesh keeps to one side of the grid or to one run of wall cells, so that no box reaches over the play field.
  addParts("env-pavement", pavementParts(layout));
  for (const axis of ["x", "y"] as const) {
    for (const end of ["start", "end"] as const) {
      addParts(`env-road-${axis}-${end}`, outerRoadParts(layout, axis, end));
    }
  }
  addParts("env-road-paint", roadPaintParts(layout));
  addStands("env-houses", houseStands(layout));
  addStands("env-back", [...poleStands(layout), ...backStands(layout)]);
  addStands("env-left", sideStands(layout, -1));
  addStands("env-right", sideStands(layout, 1));
  addStands("env-front", frontStands(layout));
  for (const [y, top] of [
    [0, TILES.walls.back],
    [layout.height - 1, TILES.walls.front],
  ] as const) {
    for (const run of wallRuns(layout, y)) {
      addParts(`env-blossoms-${y}-${run[0]}`, blossomParts(run, y, top));
    }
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
