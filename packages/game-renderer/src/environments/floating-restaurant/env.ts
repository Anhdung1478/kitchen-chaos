import {
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { instancedMaterial } from "../../materials.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import { createPrng } from "../../prng.js";
import type { ModelContext } from "../../registry.js";
import { createGlowSprites } from "../../overlays/glow.js";
import { LAMPS, PALETTE, THEMES } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";
import { layoutFromAscii } from "../ascii-layout.js";
import { ownWithObject } from "../env-lifecycle.js";
import { LEVEL_FIXTURES } from "../fixtures.js";
import { servingPasses } from "../lamps.js";
import { boatParts, hillParts, lilyPadParts, sunParts } from "./props.js";
import { createWater, WATER } from "./water.js";

const THEME = THEMES["floating-restaurant"];

/** Pilings under the deck edges, lantern posts, and the floating lanterns' drift. */
export const FLOATING = {
  piling: { radius: 0.07, bottom: -1.2, top: -0.05 },
  post: { radius: 0.045, height: 1.6, out: 0.2, channelOut: 0.3 },
  lantern: { radius: 0.12, height: 0.26 },
  drifter: { count: 10, radius: 0.08, y: -0.22, bob: 0.02, seed: 71 },
} as const;

const geometryId = (layout: LevelLayout, name: string): string =>
  `env:floating-restaurant|${layout.width}x${layout.height}|${name}`;

function solidAt(layout: LevelLayout, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= layout.width || y >= layout.height) return false;
  return layout.tiles[y * layout.width + x] !== "water";
}

/**
 * Every outer corner of every solid cell that touches water or the outside: a corner one of whose four cells is open
 * water or outside the grid. Deduplicated, in row-major order of the corners.
 */
export function pilingCorners(layout: LevelLayout): [number, number][] {
  const out: [number, number][] = [];
  for (let z = 0; z <= layout.height; z += 1) {
    for (let x = 0; x <= layout.width; x += 1) {
      const cells: [number, number][] = [
        [x - 1, z - 1],
        [x, z - 1],
        [x - 1, z],
        [x, z],
      ];
      const solid = cells.filter(([cx, cz]) => solidAt(layout, cx, cz)).length;
      if (solid > 0 && solid < 4) out.push([x, z]);
    }
  }
  return out;
}

/**
 * The 4 corners just outside the grid, and every mouth of a water channel: a run of water in the first or last row
 * inside the walls with a deck on both sides of it.
 */
export function postSpots(layout: LevelLayout): [number, number][] {
  const { width, height } = layout;
  const o = FLOATING.post.out;
  const spots: [number, number][] = [
    [-o, -o],
    [width + o, -o],
    [-o, height + o],
    [width + o, height + o],
  ];
  const c = FLOATING.post.channelOut;
  for (const [y, z] of [
    [1, -c],
    [height - 2, height + c],
  ] as const) {
    for (let from = 1; from < width - 1; from += 1) {
      if (solidAt(layout, from, y) || !solidAt(layout, from - 1, y)) continue;
      let to = from;
      while (to < width && !solidAt(layout, to, y)) to += 1;
      if (to < width) spots.push([(from + to) / 2, z]);
    }
  }
  return spots;
}

/**
 * On the railing behind each serving window: a lantern post there lights the pass. None where that cell is no railing
 * (open water, a deck).
 */
export function servingPostSpots(layout: LevelLayout): [number, number][] {
  return servingPasses(layout).flatMap(({ x, z, front }): [number, number][] => {
    const at: [number, number] = [x - front[0], z - front[1]];
    const [cx, cy] = [Math.floor(at[0]), Math.floor(at[1])];
    return layout.tiles[cy * layout.width + cx] === "wall" ? [at] : [];
  });
}

function instanced(
  geometry: BufferGeometry,
  material: Material,
  name: string,
  spots: readonly (readonly [number, number, number])[],
  shadow: boolean,
): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, Math.max(spots.length, 1));
  mesh.name = name;
  const m = new Matrix4();
  spots.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
  mesh.count = spots.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  return mesh;
}

function pilings(kit: RendererKit, layout: LevelLayout): InstancedMesh {
  const { radius, bottom, top } = FLOATING.piling;
  const geometry = kit.geometries.get("env:floating-restaurant|piling", () =>
    bakeParts([
      {
        shape: {
          kind: "cylinder",
          radiusTop: radius,
          radiusBottom: radius,
          height: top - bottom,
          radialSegments: 8,
        },
        color: THEME.floorSide,
        position: [0, (top + bottom) / 2, 0],
      },
    ]),
  );
  const spots = pilingCorners(layout).map(([x, z]) => [x, 0, z] as const);
  return instanced(
    geometry,
    instancedMaterial(kit.materials, kit.materials.matte),
    "env-pilings",
    spots,
    false,
  );
}

/** Where something stands on the ground. */
type Spot = readonly [x: number, y: number, z: number];

/** Lantern posts: a capsule post standing in the water with gold caps above and below the lantern; the lanterns and their halos. */
function lanternPosts(kit: RendererKit, layout: LevelLayout): Mesh[] {
  const { post, lantern } = FLOATING;
  const base = WATER.y;
  const lanternY = base + post.height + lantern.height / 2;
  const postParts = ([x, , z]: Spot): PartSpec[] => [
    {
      shape: {
        kind: "capsule",
        radius: post.radius,
        length: post.height - 2 * post.radius,
        capSegments: 2,
        radialSegments: 8,
      },
      color: THEME.floorSide,
      position: [x, base + post.height / 2, z],
    },
    ...[-1, 1].map((side): PartSpec => ({
      shape: {
        kind: "cylinder",
        radiusTop: 0.07,
        radiusBottom: 0.08,
        height: 0.035,
        radialSegments: 10,
      },
      color: PALETTE.gold,
      position: [x, lanternY + side * (lantern.height / 2 + 0.012), z],
    })),
  ];
  const r = lantern.radius;
  const h = lantern.height / 2;
  const body = kit.geometries.get("env:floating-restaurant|lantern", () =>
    bakeParts([
      {
        shape: {
          kind: "lathe",
          points: [
            [0, -h],
            [r * 0.6, -h],
            [r * 0.95, -h * 0.5],
            [r, 0],
            [r * 0.95, h * 0.5],
            [r * 0.6, h],
            [0, h],
          ],
          segments: 12,
        },
        color: THEME.accentA,
        position: [0, lanternY, 0],
      },
    ]),
  );
  const around = postSpots(layout).map(([x, z]): Spot => [x, 0, z]);
  const passes = servingPostSpots(layout).map(([x, z]): Spot => [x, 0, z]);
  const spots = [...around, ...passes];
  // The posts never move and are merged into the level: a mesh for each row, so that none reaches over the decks.
  const rows = [
    around.filter(([, , z]) => z < 0),
    around.filter(([, , z]) => z >= 0),
    ...passes.map((spot) => [spot]),
  ];
  const halos = createGlowSprites(
    kit,
    spots.map(([x, , z]) => ({
      at: [x, lanternY, z],
      radius: lantern.radius,
      color: LAMPS["floating-restaurant"].lantern.color,
    })),
  );
  markDynamic(halos);
  return [
    ...rows.map((row) => {
      const mesh = new Mesh(
        kit.geometries.get(`env:floating-restaurant|lantern-posts|${row.join(";")}`, () =>
          bakeParts(row.flatMap(postParts)),
        ),
        kit.materials.matte,
      );
      mesh.name = "env-lantern-posts";
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    }),
    instanced(
      body,
      instancedMaterial(kit.materials, kit.materials.unlit),
      "env-lanterns",
      spots,
      true,
    ),
    halos,
  ];
}

/** Ten small lanterns drifting on slow circles outside the grid and bobbing on the water. */
function floatingLanterns(
  kit: RendererKit,
  layout: LevelLayout,
): { mesh: InstancedMesh; update(time: number): void; resting: boolean } {
  const { count, radius, y, bob, seed } = FLOATING.drifter;
  const geometry = kit.geometries.get("env:floating-restaurant|drifter", () =>
    bakeParts([
      {
        shape: {
          kind: "lathe",
          points: [
            [0, -radius * 0.7],
            [radius * 0.75, -radius * 0.6],
            [radius, 0],
            [radius * 0.75, radius * 0.6],
            [0, radius * 0.7],
          ],
          segments: 8,
        },
        color: PALETTE.glow,
      },
    ]),
  );
  const next = createPrng(seed);
  const { width, height } = layout;
  // Each lantern circles a centre far enough out that its whole circle stays outside the grid.
  const paths = Array.from({ length: count }, (_, i) => {
    const r = 1 + 2 * next();
    const period = 40 + 30 * next();
    const phase = next() * Math.PI * 2;
    const along = next();
    const off = r + 0.4 + 1.2 * next();
    const side = i % 4;
    const cx = side === 0 ? -off : side === 1 ? width + off : along * width;
    const cz = side === 2 ? -off : side === 3 ? height + off : along * height;
    return { cx, cz, r, speed: (Math.PI * 2) / period, phase };
  });
  const mesh = new InstancedMesh(
    geometry,
    instancedMaterial(kit.materials, kit.materials.unlit),
    count,
  );
  mesh.name = "env-floating-lanterns";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // The lanterns move: no bounding sphere to keep up to date.
  mesh.frustumCulled = false;
  markDynamic(mesh);
  const m = new Matrix4();
  const update = (time: number): void => {
    for (let i = 0; i < count; i += 1) {
      const p = paths[i];
      if (p === undefined) continue;
      const a = p.phase + p.speed * time;
      m.makeTranslation(
        p.cx + p.r * Math.cos(a),
        y + bob * Math.sin(time + i),
        p.cz + p.r * Math.sin(a),
      );
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(kit.time.value);
  return { mesh, update, resting: false };
}

function layer(
  kit: RendererKit,
  layout: LevelLayout,
  name: string,
  material: Material,
  parts: () => readonly PartSpec[],
  shadow: boolean,
): Mesh {
  const mesh = new Mesh(
    kit.geometries.get(geometryId(layout, name), () => bakeParts(parts())),
    material,
  );
  mesh.name = name;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The Floating Restaurant around and under the decks: the shader water (live), pilings at the deck edges, lantern
 * posts at the corners and channel mouths with red lanterns and halos, a post behind each serving window, ten floating
 * lanterns drifting outside the grid, a moored boat, lily pads, low hills on the far shore and the low sun. The water
 * and the floating lanterns are tied to the kit (and to a level view holding them): the lanterns move in the kit's
 * update, the water's shore texture is released with them.
 */
export function createFloatingEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const fixture = LEVEL_FIXTURES["floating-restaurant"];
  const layout =
    ctx.variant.layout ?? layoutFromAscii("floating-restaurant", fixture.rows, fixture.crates);
  const root = new Group();
  root.name = ctx.key;
  const water = createWater(kit, layout);
  const drifters = floatingLanterns(kit, layout);
  root.add(
    water.mesh,
    pilings(kit, layout),
    ...lanternPosts(kit, layout),
    drifters.mesh,
    layer(kit, layout, "env-boat", kit.materials.matte, () => boatParts(layout), true),
    layer(kit, layout, "env-lily-pads", kit.materials.matte, () => lilyPadParts(layout), false),
    layer(kit, layout, "env-hills", kit.materials.matte, () => hillParts(layout), false),
    layer(kit, layout, "env-sun", kit.materials.unlit, () => sunParts(layout), false),
  );
  ownWithObject(kit, water.mesh, {
    update: () => {
      // Reduced motion: the lanterns rest at their starting spots (written once, then left alone).
      if (kit.reducedMotion) {
        if (!drifters.resting) drifters.update(0);
        drifters.resting = true;
        return;
      }
      drifters.resting = false;
      drifters.update(kit.time.value);
    },
    dispose: () => water.dispose(),
  });
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
