import {
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bakeParts, transformed, type PartSpec } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { instancedMaterial } from "../../materials.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import type { LightPool } from "../../overlays/light-pool.js";
import type { ModelContext } from "../../registry.js";
import type { LevelLayout, Vec3 } from "../../types.js";
import { ownWithObject } from "../env-lifecycle.js";
import { fixtureLayoutOf } from "../fixtures.js";
import type { IsBurning } from "../lamps.js";
import {
  BALLOON,
  balloonSpots,
  burnerParts,
  envelopeParts,
  FLAME,
  ropeParts,
  sparParts,
  type BalloonSpot,
} from "./balloon.js";
import { basketParts, COIL, SPARE_BAG } from "./basket-parts.js";
import { findBaskets, type Basket } from "./baskets.js";
import { TILES } from "./floor.js";
import { BALLOONS, COLORS, type BalloonColors } from "./palette.js";
import { createSky } from "./sky.js";

/** The light of this kitchen's lamps (overlays/light-pool.ts): none, it is a bright morning. */
export const skyBalloonsPools: (
  layout: LevelLayout,
  isBurning: IsBurning,
) => LightPool[] = () => [];

const balloonColors = (index: number): BalloonColors =>
  BALLOONS[index % BALLOONS.length] ?? { main: COLORS.far, second: COLORS.farAlt };

const merged = (geometries: BufferGeometry[]): BufferGeometry => {
  const all = mergeGeometries(geometries);
  for (const g of geometries) g.dispose();
  return all;
};

/** Parts of a balloon, made from its load ring up, at their place in the world. */
function onRing(parts: readonly PartSpec[], { ring }: BalloonSpot): BufferGeometry {
  const g = bakeParts(parts);
  const placed = transformed(g, { position: ring, rotation: [-BALLOON.lean, 0, 0] });
  g.dispose();
  return placed;
}

/** Balloons far below and beside the kitchen, small and pale: grid sides (-1 left, 1 right), tiles out, row, height. */
const FAR = [
  { side: -1, out: 1.5, row: 0.98, y: -5, scale: 0.36 },
  { side: 1, out: 0.7, row: 0.42, y: -6, scale: 0.26 },
  { side: 1, out: 2.6, row: 0.1, y: -5.5, scale: 0.3 },
] as const;

function farBalloons(layout: LevelLayout): BufferGeometry {
  const colors = { main: COLORS.far, second: COLORS.farAlt };
  return merged(
    FAR.map(({ side, out, row, y, scale }, i) => {
      const g = bakeParts([...envelopeParts(i, colors), ...burnerParts()]);
      const placed = transformed(g, {
        position: [side < 0 ? -out : layout.width + out, y, row * layout.height + 0.7 * y],
        rotation: [-BALLOON.lean, 0, 0],
        scale,
      });
      g.dispose();
      return placed;
    }),
  );
}

/** The iron arm from under a basket to the hub of each plank that turns beside it. */
function armParts(layout: LevelLayout): PartSpec[] {
  const tileAt = (x: number, y: number): string | undefined =>
    x < 0 || y < 0 || x >= layout.width || y >= layout.height
      ? undefined
      : layout.tiles[y * layout.width + x];
  return (layout.planks ?? []).flatMap(({ pivot: { x, y } }): PartSpec[] => {
    const side = (
      [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const
    ).find(([dx, dy]) => tileAt(x + dx, y + dy) === "floor");
    if (side === undefined) return [];
    const [dx, dy] = side;
    return [
      {
        shape: {
          kind: "roundedBox",
          size: [Math.abs(dx) * 0.8 + 0.1, 0.1, Math.abs(dy) * 0.8 + 0.1],
          radius: 0.02,
          segments: 1,
        },
        color: COLORS.iron,
        position: [x + 0.5 + dx * 0.4, -0.55, y + 0.5 + dy * 0.4],
      },
    ];
  });
}

/** The corner blocks that can carry something: those with basket behind them on the screen (they are as high as the sides). */
function shelfCells(layout: LevelLayout, baskets: readonly Basket[]): [number, number][] {
  return baskets.flatMap(({ walls }) =>
    walls
      .filter(([x, y]) => layout.tiles[(y + 1) * layout.width + x] === "floor")
      .map(([x, y]): [number, number] => [x, y]),
  );
}

function instanced(
  kit: RendererKit,
  name: string,
  parts: readonly PartSpec[],
  material: Material,
  spots: readonly Vec3[],
): InstancedMesh {
  const mesh = new InstancedMesh(
    kit.geometries.get(`env:sky-balloons|${name}`, () => bakeParts(parts)),
    instancedMaterial(kit.materials, material),
    Math.max(spots.length, 1),
  );
  mesh.name = name;
  const m = new Matrix4();
  spots.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
  mesh.count = spots.length;
  mesh.visible = spots.length > 0;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  return mesh;
}

/** The burners' flames, flickering a little; still under reduced motion and at Low. */
function flames(
  kit: RendererKit,
  spots: readonly BalloonSpot[],
): { mesh: InstancedMesh; update(): void } {
  const turn = new Quaternion().setFromEuler(new Euler(-BALLOON.lean, 0, 0));
  const foot = new Vector3(0, 0.14, 0).applyQuaternion(turn);
  const at = spots.map(({ ring }) => new Vector3(...ring).add(foot));
  const mesh = instanced(
    kit,
    "env-flames",
    FLAME,
    kit.materials.unlit,
    spots.map((s) => s.ring),
  );
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  markDynamic(mesh);
  const matrix = new Matrix4();
  const scale = new Vector3();
  const update = (): void => {
    const still = kit.reducedMotion || kit.quality === "low";
    const t = still ? 0 : kit.time.value;
    for (let i = 0; i < at.length; i += 1) {
      const position = at[i];
      if (position === undefined) continue;
      const height = 1 + 0.16 * Math.sin(t * 9 + i * 2.1) + 0.08 * Math.sin(t * 23 + i);
      mesh.setMatrixAt(i, matrix.compose(position, turn, scale.set(1, height, 1)));
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update();
  return { mesh, update };
}

/**
 * The Sky Balloons round the tiles: the sky far below (live), the rims, sides and cloths of the baskets, and beside or
 * behind the grid a striped balloon for each basket, tied by ropes to two spars under it. A basket's cloth has the
 * colours of its balloon. Small pale balloons float far below.
 */
export function createSkyBalloonsEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const layout = ctx.variant.layout ?? fixtureLayoutOf("sky-balloons");
  const root = new Group();
  root.name = ctx.key;
  const baskets = findBaskets(layout);
  const spots = balloonSpots(layout, baskets);
  // The baskets follow from the tiles and the planks: layouts that agree on these share their geometry.
  const id = `env:sky-balloons|${layout.width}|${layout.tiles.join()}|${JSON.stringify(layout.planks ?? [])}`;
  const add = (name: string, build: () => BufferGeometry): Mesh => {
    const mesh = new Mesh(kit.geometries.get(`${id}|${name}`, build), kit.materials.matte);
    mesh.name = name;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  const sky = createSky(kit, layout, baskets);
  root.add(sky.mesh);
  if (baskets.length > 0) {
    add("env-baskets", () =>
      bakeParts([
        ...baskets.flatMap((basket, i) => basketParts(layout, basket, balloonColors(i))),
        ...spots.flatMap(sparParts),
        ...armParts(layout),
      ]),
    );
    spots.forEach((spot, i) => {
      // One mesh for each: together they would span the grid.
      add(`env-rigging-${i}`, () =>
        merged([bakeParts(ropeParts(spot)), onRing(burnerParts(), spot)]),
      );
    });
    const envelopes = add("env-balloons", () =>
      merged(spots.map((spot, i) => onRing(envelopeParts(i, balloonColors(i)), spot))),
    );
    // Apart from the merged scenery, which throws shadows: a balloon's would darken its kitchen.
    envelopes.castShadow = false;
    envelopes.receiveShadow = false;
    markDynamic(envelopes);
  }
  add("env-far-balloons", () => farBalloons(layout));

  const shelves = shelfCells(layout, baskets).map(([x, y]): Vec3 => [
    x + 0.5,
    TILES.walls.side - 0.025,
    y + 0.5,
  ]);
  for (const [name, parts, odd] of [
    ["env-rope-coils", COIL, 0],
    ["env-spare-bags", SPARE_BAG, 1],
  ] as const) {
    const mesh = instanced(
      kit,
      name,
      parts,
      kit.materials.matte,
      shelves.filter((_, i) => i % 2 === odd),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  const fire = flames(kit, spots);
  root.add(fire.mesh);
  ownWithObject(kit, sky.mesh, { update: fire.update, dispose: () => sky.dispose() });
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
