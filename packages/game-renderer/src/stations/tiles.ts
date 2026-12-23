import {
  CylinderGeometry,
  Group,
  Mesh,
  PlaneGeometry,
  type Box3,
  type BufferGeometry,
  type Object3D,
} from "three";
import { TILES as BUSY_STREET } from "../environments/busy-street/floor.js";
import { TILES as SKY_BALLOONS } from "../environments/sky-balloons/floor.js";
import { TILES as VOLCANO_RIM } from "../environments/volcano-rim/floor.js";
import { bakeParts, createPrng, type PartSpec } from "../geometry.js";
import type { LevelTheme } from "../keys.js";
import type { RendererKit } from "../kit.js";
import { markDynamic, setModelMeta } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { FOOD, PALETTE, THEMES } from "../style/palette.js";
import { boxFaces, darken, lighten, mix } from "./shared.js";

export const TILE = {
  floor: { size: 0.98, thickness: 0.04 },
  pavers: { per: 2, bevel: 0.03, depth: 0.004 },
  deck: { plank: [0.32, 0.05, 0.98], xs: [-0.33, 0, 0.33], bottom: -0.35, shade: 0.04 },
  wall: { radius: 0.04, trim: { size: 1.02, height: 0.06 }, defaultHeight: 1.3 },
  railing: { post: 0.08, x: 0.46, rail: [1, 0.05, 0.06], middle: 0.55, defaultHeight: 0.55 },
  water: { y: -0.2 },
  gangplank: {
    plank: [0.98, 0.05, 0.28],
    zs: [-0.3, 0, 0.3],
    post: { radius: 0.035, height: 0.35, at: 0.46, bottom: -0.05 },
    rope: { radius: 0.012, sag: 0.05 },
    lamp: 0.06,
    /** The chain across each deck edge while the planks are pulled back: height, bead radius, beads per edge. */
    barrier: { y: 0.32, bead: 0.08, beads: 6, sag: 0.04 },
    /** Planks travel this far in x, and drop by `drop`, when fully retracted. */
    travel: 0.98,
    drop: 0.06,
  },
} as const;

/** What lies round a kitchen: ground, the level's own water, or a drop into sky or lava. */
export type Surroundings = "ground" | "water" | "sky" | "lava";

/** What a level builder needs to know of a theme besides its colours. */
export interface ThemeShape {
  readonly surroundings: Surroundings;
  /**
   * "deck": a platform above its surroundings. Its floor reaches under the walls, and a wall with the drop in front of
   * it is as low as the front row.
   */
  readonly floorKind: "solid" | "deck";
  /** Wall heights: the back row, the side columns (and any wall inside), the front row. */
  readonly walls: { readonly back: number; readonly side: number; readonly front: number };
}

/** A theme that draws its own tiles (environments/<theme>/floor.ts). Each function returns the parts of one cell. */
export interface ThemeTiles extends ThemeShape {
  /** Half the width of a floor tile and of a wall block, for the models' footprints. */
  readonly floorHalf: number;
  readonly wallHalf: readonly [number, number];
  floor(alternate: boolean): PartSpec[];
  /** A wall block `height` tall. */
  wall(height: number): PartSpec[];
  /** A road cell of a lane along x, its top at y 0. */
  road(): PartSpec[];
  /** A gate in the border, its front (+z) facing into the kitchen. */
  gate(): PartSpec[];
  /** A cell that a turning plank covers at times; none draws nothing. */
  plank(): PartSpec[];
}

const OWN_TILES: Partial<Record<LevelTheme, ThemeTiles>> = {
  "busy-street": BUSY_STREET,
  "sky-balloons": SKY_BALLOONS,
  "volcano-rim": VOLCANO_RIM,
};

const KITCHEN: ThemeShape = {
  surroundings: "ground",
  floorKind: "solid",
  walls: { back: 1.3, side: 0.9, front: 0.28 },
};

export const THEME_SHAPES: Readonly<Record<LevelTheme, ThemeShape>> = {
  "starter-kitchen": KITCHEN,
  "night-market": KITCHEN,
  "floating-restaurant": {
    surroundings: "water",
    floorKind: "deck",
    walls: { back: 0.55, side: 0.55, front: 0.28 },
  },
  "busy-street": BUSY_STREET,
  "sky-balloons": SKY_BALLOONS,
  "volcano-rim": VOLCANO_RIM,
  "test-kitchen": KITCHEN,
};

const isDeck = (theme: LevelTheme): boolean => THEME_SHAPES[theme].floorKind === "deck";

/**
 * The top of one paver: a flat square face with a 45° chamfer `bevel` wide all round (a four-sided frustum, flat
 * shaded), its top at y 0. 16 triangles, where an extruded bevel costs 92.
 */
function paverTop(cell: number, bevel: number): BufferGeometry {
  const half = cell / 2;
  const frustum = new CylinderGeometry(
    (half - bevel) * Math.SQRT2,
    half * Math.SQRT2,
    bevel,
    4,
    1,
    false,
    Math.PI / 4,
  ).toNonIndexed();
  frustum.translate(0, -bevel / 2, 0);
  frustum.deleteAttribute("normal");
  frustum.computeVertexNormals();
  return frustum;
}

function floorParts(theme: LevelTheme, alternate: boolean): PartSpec[] {
  const own = OWN_TILES[theme];
  if (own !== undefined) return own.floor(alternate);
  const t = THEMES[theme];
  const main = alternate ? t.floorB : t.floorA;
  if (isDeck(theme)) {
    const { plank, xs, bottom, shade } = TILE.deck;
    const next = createPrng(alternate ? 2 : 1);
    const planks = xs.map((x, i): PartSpec => {
      const base = (i % 2 === 0) !== alternate ? t.floorA : t.floorB;
      const amount = (next() * 2 - 1) * shade;
      return {
        shape: { kind: "roundedBox", size: plank, radius: 0.01, segments: 1 },
        color: amount >= 0 ? lighten(base, amount) : darken(base, -amount),
        position: [x, -plank[1] / 2, 0],
      };
    });
    const deck: PartSpec = {
      shape: {
        kind: "geometry",
        geometry: boxFaces(
          [-0.5, bottom, -0.5],
          [0.5, -plank[1], 0.5],
          ["px", "nx", "py", "pz", "nz"],
        ),
      },
      color: t.floorSide,
    };
    return [...planks, deck];
  }
  if (theme === "night-market") {
    const { per, bevel, depth } = TILE.pavers;
    const cell = TILE.floor.size / per;
    const parts: PartSpec[] = [];
    for (let i = 0; i < per; i += 1) {
      for (let j = 0; j < per; j += 1) {
        const x = (i - (per - 1) / 2) * cell;
        const z = (j - (per - 1) / 2) * cell;
        parts.push(
          {
            shape: { kind: "geometry", geometry: paverTop(cell, bevel) },
            color: main,
            position: [x, 0, z],
          },
          {
            shape: {
              kind: "geometry",
              geometry: boxFaces(
                [-cell / 2, -bevel - depth - bevel, -cell / 2],
                [cell / 2, -bevel, cell / 2],
                ["px", "nx", "pz", "nz"],
              ),
            },
            color: main,
            position: [x, 0, z],
          },
        );
      }
    }
    return parts;
  }
  const { size, thickness } = TILE.floor;
  return [
    {
      shape: { kind: "roundedBox", size: [size, thickness, size], radius: 0.01, segments: 1 },
      color: main,
      position: [0, -thickness / 2, 0],
    },
  ];
}

/**
 * The floor of one cell, its top at y 0: a slab in floorA (floorB when `alternate`), pavers with chamfered edges at
 * the night market, three planks on a deep deck at the floating restaurant. Cached per theme and colour.
 */
export function floorGeometry(
  kit: RendererKit,
  theme: LevelTheme,
  alternate: boolean,
): BufferGeometry {
  return kit.geometries.get(`tile:floor|${theme}|${alternate ? "B" : "A"}`, () =>
    bakeParts(floorParts(theme, alternate)),
  );
}

function wallParts(theme: LevelTheme, height: number): PartSpec[] {
  const own = OWN_TILES[theme];
  if (own !== undefined) return own.wall(height);
  const t = THEMES[theme];
  if (isDeck(theme)) {
    const { post, x, rail, middle } = TILE.railing;
    const railPart = (top: number): PartSpec => ({
      shape: {
        kind: "geometry",
        geometry: boxFaces(
          [-rail[0] / 2, top - rail[1], -rail[2] / 2],
          [rail[0] / 2, top, rail[2] / 2],
          ["px", "nx", "py", "ny", "pz", "nz"],
        ),
      },
      color: t.wallBody,
    });
    return [
      ...[-x, x].map((px): PartSpec => ({
        shape: { kind: "roundedBox", size: [post, height, post], radius: 0.015, segments: 1 },
        color: t.wallBody,
        position: [px, height / 2, 0],
      })),
      railPart(middle * height + rail[1] / 2),
      railPart(height),
    ];
  }
  const { radius, trim } = TILE.wall;
  const body = height - trim.height / 2;
  const half = trim.size / 2;
  return [
    {
      // One rounding segment: a level repeats the block forty times or more.
      shape: { kind: "roundedBox", size: [1, body, 1], radius, segments: 1 },
      color: t.wallBody,
      position: [0, body / 2, 0],
    },
    {
      shape: {
        kind: "geometry",
        geometry: boxFaces(
          [-half, height - trim.height, -half],
          [half, height, half],
          ["px", "nx", "py", "pz", "nz"],
        ),
      },
      color: t.wallTrim,
    },
  ];
}

/**
 * A wall block `height` tall (trim included): a rounded box in wallBody under a wallTrim cap that overhangs by 0.01.
 * The floating restaurant has a railing instead (two posts and two rails). Cached per theme and height.
 */
export function wallGeometry(kit: RendererKit, theme: LevelTheme, height: number): BufferGeometry {
  return kit.geometries.get(`tile:wall|${theme}|${height}`, () =>
    bakeParts(wallParts(theme, height)),
  );
}

function tileMesh(geometry: BufferGeometry, material: Mesh["material"], name: string): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function tileRoot(
  ctx: ModelContext,
  children: readonly Object3D[],
  footprint: readonly [number, number],
): Group {
  const root = new Group();
  root.name = ctx.key;
  for (const child of children) root.add(child);
  setModelMeta(root, { key: ctx.key, family: "tile", blockout: false, anchors: {}, footprint });
  return root;
}

export function createFloorTile(ctx: ModelContext): Object3D {
  const theme = ctx.variant.theme;
  const mesh = tileMesh(floorGeometry(ctx.kit, theme, false), ctx.kit.materials.matte, "floor");
  mesh.castShadow = false;
  const half = OWN_TILES[theme]?.floorHalf ?? (isDeck(theme) ? 0.5 : TILE.floor.size / 2);
  return tileRoot(ctx, [mesh], [half, half]);
}

export function createWallTile(ctx: ModelContext): Object3D {
  const theme = ctx.variant.theme;
  const height = THEME_SHAPES[theme].walls.back;
  const mesh = tileMesh(wallGeometry(ctx.kit, theme, height), ctx.kit.materials.matte, "wall");
  const footprint =
    OWN_TILES[theme]?.wallHalf ??
    (isDeck(theme)
      ? ([0.5, TILE.railing.post / 2] as const)
      : ([TILE.wall.trim.size / 2, TILE.wall.trim.size / 2] as const));
  return tileRoot(ctx, [mesh], footprint);
}

/** A flat quad of water a little below the floor, in the theme's ground colour blended halfway to water. */
export function createWaterTile(ctx: ModelContext): Object3D {
  const theme = ctx.variant.theme;
  const geometry = ctx.kit.geometries.get(`tile:water|${theme}`, () =>
    bakeParts([
      {
        shape: { kind: "geometry", geometry: new PlaneGeometry(1, 1) },
        color: mix(THEMES[theme].ground, PALETTE.water, 0.5),
        rotation: [-Math.PI / 2, 0, 0],
        position: [0, TILE.water.y, 0],
      },
    ]),
  );
  const mesh = tileMesh(geometry, ctx.kit.materials.liquid, "water");
  mesh.castShadow = false;
  return tileRoot(ctx, [mesh], [0.5, 0.5]);
}

/** The parts of a theme's own tile as a model, as wide as they are; no parts, no mesh. */
function ownTile(ctx: ModelContext, name: "road" | "gate" | "plank", parts: PartSpec[]): Object3D {
  if (parts.length === 0) return tileRoot(ctx, [], [0, 0]);
  const geometry = ctx.kit.geometries.get(`tile:${name}|${ctx.variant.theme}`, () =>
    bakeParts(parts),
  );
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox as Box3;
  const mesh = tileMesh(geometry, ctx.kit.materials.matte, name);
  mesh.castShadow = name === "gate";
  return tileRoot(ctx, [mesh], [Math.max(-min.x, max.x), Math.max(-min.z, max.z)]);
}

/** A road cell: the theme's, or the floor's slab in asphalt grey. */
export function createRoadTile(ctx: ModelContext): Object3D {
  const own = OWN_TILES[ctx.variant.theme];
  if (own !== undefined) return ownTile(ctx, "road", own.road());
  const { size, thickness } = TILE.floor;
  const slab: PartSpec = {
    shape: { kind: "roundedBox", size: [size, thickness, size], radius: 0.01, segments: 1 },
    color: PALETTE.steelDark,
    position: [0, -thickness / 2, 0],
  };
  return ownTile(ctx, "road", [slab]);
}

/** A gate: the theme's opening, or a piece of wall. */
export function createGateTile(ctx: ModelContext): Object3D {
  const own = OWN_TILES[ctx.variant.theme];
  return own === undefined ? createWallTile(ctx) : ownTile(ctx, "gate", own.gate());
}

/** A cell under a turning plank: what the theme shows there, or water. */
export function createPlankTile(ctx: ModelContext): Object3D {
  const own = OWN_TILES[ctx.variant.theme];
  return own === undefined ? createWaterTile(ctx) : ownTile(ctx, "plank", own.plank());
}

/** A gangplank: a sliding group of three planks, corner posts with sagging ropes, and two warning lamps. */
export function createGangplank(ctx: ModelContext): Object3D {
  const theme = ctx.variant.theme;
  const t = THEMES[theme];
  const g = TILE.gangplank;
  const { kit } = ctx;
  const planks = kit.geometries.get(`tile:gangplank|${theme}|planks`, () =>
    bakeParts(
      g.zs.map((z) => ({
        shape: { kind: "roundedBox", size: g.plank, radius: 0.01, segments: 1 },
        color: t.floorA,
        position: [0, -g.plank[1] / 2, z],
      })),
    ),
  );
  const postTop = g.post.bottom + g.post.height;
  const frame = kit.geometries.get(`tile:gangplank|${theme}|frame`, () =>
    bakeParts([
      ...[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz): PartSpec => ({
          shape: {
            kind: "capsule",
            radius: g.post.radius,
            length: g.post.height - 2 * g.post.radius,
            radialSegments: 8,
            capSegments: 2,
          },
          color: t.floorSide,
          position: [sx * g.post.at, g.post.bottom + g.post.height / 2, sz * g.post.at],
        })),
      ),
      ...[-1, 1].map((sz): PartSpec => ({
        shape: {
          kind: "tube",
          points: [
            [-g.post.at, postTop - 0.04, sz * g.post.at],
            [0, postTop - 0.04 - g.rope.sag, sz * g.post.at],
            [g.post.at, postTop - 0.04, sz * g.post.at],
          ],
          radius: g.rope.radius,
          tubularSegments: 12,
          radialSegments: 6,
        },
        color: FOOD.rice.rim,
      })),
    ]),
  );
  const lamps = kit.geometries.get("tile:gangplank|lamps", () =>
    bakeParts(
      [-1, 1].map((sz) => ({
        shape: { kind: "sphere", radius: g.lamp, widthSegments: 8, heightSegments: 6 },
        color: PALETTE.gold,
        position: [g.post.at, postTop + g.lamp * 0.6, sz * g.post.at],
      })),
    ),
  );
  const barrier = tileMesh(
    kit.geometries.get("tile:gangplank|barrier", () =>
      bakeParts(
        [-1, 1].flatMap((sx) => {
          const b = g.barrier;
          const edge = g.post.at;
          const rope = (t: number): number => b.y - 4 * b.sag * t * (1 - t);
          return [
            {
              shape: {
                kind: "tube",
                points: [0, 1 / 4, 1 / 2, 3 / 4, 1].map((t): [number, number, number] => [
                  sx * edge,
                  rope(t),
                  -edge + 2 * edge * t,
                ]),
                radius: 0.02,
                tubularSegments: 8,
                radialSegments: 5,
              },
              color: PALETTE.red,
            } satisfies PartSpec,
            ...Array.from({ length: b.beads }, (_, i): PartSpec => {
              const t = (i + 0.5) / b.beads;
              return {
                shape: { kind: "sphere", radius: b.bead, widthSegments: 6, heightSegments: 4 },
                color: i % 2 === 0 ? PALETTE.red : PALETTE.cream,
                position: [sx * edge, rope(t), -edge + 2 * edge * t],
              };
            }),
          ];
        }),
      ),
    ),
    kit.materials.matte,
    "barrier",
  );
  barrier.visible = false;
  barrier.castShadow = false;
  barrier.userData["noOutline"] = true;
  markDynamic(barrier);
  const plank = new Group();
  plank.name = "plank";
  plank.add(tileMesh(planks, kit.materials.matte, "planks"));
  markDynamic(plank);
  const warning = new Mesh(lamps, kit.materials.unlit);
  warning.name = "warning";
  warning.visible = false;
  warning.userData["noOutline"] = true;
  markDynamic(warning);
  const half = g.post.at + g.post.radius;
  return tileRoot(
    ctx,
    [tileMesh(frame, kit.materials.matte, "frame"), plank, warning, barrier],
    [half, half],
  );
}

/**
 * Drives a gangplank: `extension` 1 lays the planks across, 0 slides them `travel` to the right and `drop` down
 * (under the next deck) and shows the red and cream chain across both deck edges (below one half, so a half-open plank
 * is still marked as unsafe) and keeps the lamps lit steadily; while `warning` is true the planks rock and the lamps blink at 2 Hz (on while floor(4t) is
 * even). Transforms and visibility only, no allocation.
 */
export function setGangplankState(
  gangplank: Object3D,
  extension: number,
  warning: boolean,
  time: number,
): void {
  const plank = gangplank.getObjectByName("plank");
  if (plank !== undefined) {
    const out = 1 - extension;
    plank.position.x = out * TILE.gangplank.travel;
    plank.position.y = -out * TILE.gangplank.drop;
    plank.rotation.z = warning ? 0.04 * Math.sin(30 * time) : 0;
  }
  const barrier = gangplank.getObjectByName("barrier");
  if (barrier !== undefined) barrier.visible = extension < 0.5;
  const lamps = gangplank.getObjectByName("warning");
  if (lamps !== undefined)
    lamps.visible = extension < 0.5 || (warning && Math.floor(time * 4) % 2 === 0);
}
