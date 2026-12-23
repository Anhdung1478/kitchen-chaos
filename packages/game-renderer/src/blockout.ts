import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "./geometry";
import type { IngredientId } from "./keys";
import { setModelMeta } from "./meta";
import type { ModelContext } from "./registry";
import { CHEF_STYLES, INGREDIENT_COLOR_HEX, PALETTE, THEMES } from "./style/palette";
import { DEFAULT_ANCHORS } from "./style/proportions";
import type { Vec3 } from "./types";

const DISH_HUES = [
  PALETTE.red,
  PALETTE.gold,
  PALETTE.wood,
  PALETTE.crumbs,
  PALETTE.water,
  PALETTE.cream,
] as const;
const STATION_HUES = [
  PALETTE.red,
  PALETTE.gold,
  PALETTE.water,
  PALETTE.steel,
  PALETTE.cream,
  PALETTE.woodDark,
  PALETTE.grime,
] as const;

/** FNV-1a: a stable pick of a hue from a key. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function box(size: Vec3, color: number, y: number): PartSpec {
  const radius = Math.min(0.03, Math.min(...size) * 0.4);
  return { shape: { kind: "roundedBox", size, radius, segments: 1 }, color, position: [0, y, 0] };
}

function disc(radius: number, height: number, color: number, y: number): PartSpec {
  return {
    shape: {
      kind: "cylinder",
      radiusTop: radius,
      radiusBottom: radius,
      height,
      radialSegments: 16,
    },
    color,
    position: [0, y, 0],
  };
}

interface Shape {
  readonly parts: readonly PartSpec[];
  readonly footprint: readonly [number, number];
  readonly layer?: "base";
  readonly pieces?: number;
}

function ingredientShape(id: IngredientId, state: string): Shape {
  const height = state === "chopped" ? 0.1 : 0.2;
  const color = state === "burnt" ? PALETTE.ink : INGREDIENT_COLOR_HEX[id];
  return {
    parts: [box([0.3, height, 0.3], color, height / 2)],
    footprint: [0.15, 0.15],
    layer: "base",
    pieces: state === "chopped" ? 3 : 1,
  };
}

function shapeFor(ctx: ModelContext): Shape | null {
  const { parsed } = ctx;
  switch (parsed.family) {
    case "chef":
      return {
        parts: [
          {
            shape: { kind: "capsule", radius: 0.3, length: 0.45 },
            color: CHEF_STYLES[parsed.chef].uniform,
            position: [0, 0.525, 0],
          },
          {
            shape: { kind: "sphere", radius: 0.22 },
            color: CHEF_STYLES[parsed.chef].skin,
            position: [0, 1, 0],
          },
        ],
        footprint: [0.3, 0.3],
      };
    case "ingredient":
      return ingredientShape(parsed.ingredient, parsed.state);
    case "filled-bread":
      return ingredientShape("bread", parsed.state);
    case "cookware":
      return { parts: [disc(0.28, 0.25, PALETTE.steelDark, 0.125)], footprint: [0.28, 0.28] };
    case "container":
      return {
        parts: [disc(0.3, 0.05, parsed.dirty ? PALETTE.grime : PALETTE.white, 0.025)],
        footprint: [0.3, 0.3],
      };
    case "item":
      return {
        parts: [
          box(
            [0.25, 0.45, 0.25],
            parsed.item === "extinguisher" ? PALETTE.red : PALETTE.grime,
            0.225,
          ),
        ],
        footprint: [0.125, 0.125],
      };
    case "plated-bread":
    case "dish": {
      const hue = DISH_HUES[hash(ctx.key) % DISH_HUES.length] ?? PALETTE.red;
      return {
        parts: [
          disc(0.3, 0.04, PALETTE.white, 0.02),
          {
            shape: { kind: "sphere", radius: 0.16, widthSegments: 12, heightSegments: 8 },
            color: hue,
            position: [0, 0.06, 0],
          },
        ],
        footprint: [0.3, 0.3],
      };
    }
    case "station": {
      const hue = STATION_HUES[hash(ctx.key) % STATION_HUES.length] ?? PALETTE.red;
      return {
        parts: [
          box([0.96, 0.58, 0.96], THEMES[ctx.variant.theme].counterBody, 0.29),
          box([0.96, 0.04, 0.96], hue, 0.6),
        ],
        footprint: [0.48, 0.48],
      };
    }
    case "tile":
      switch (parsed.tile) {
        case "floor":
          return {
            parts: [box([1, 0.04, 1], THEMES[ctx.variant.theme].floorA, -0.02)],
            footprint: [0.5, 0.5],
          };
        case "road":
          return { parts: [box([1, 0.04, 1], PALETTE.steelDark, -0.02)], footprint: [0.5, 0.5] };
        case "wall":
        case "gate":
          return {
            parts: [box([1, 1.3, 1], THEMES[ctx.variant.theme].wallBody, 0.65)],
            footprint: [0.5, 0.5],
          };
        case "water":
        case "plank":
          return { parts: [box([1, 0.02, 1], PALETTE.water, -0.21)], footprint: [0.5, 0.5] };
        case "gangplank":
          return {
            parts: [box([1, 0.05, 0.9], PALETTE.wood, -0.025)],
            footprint: [0.5, 0.45],
          };
      }
      return null;
    case "walker":
      return {
        parts: [box([0.45, 1, 0.45], PALETTE.woodDark, 0.5)],
        footprint: [0.25, 0.25],
      };
    case "vehicle":
      return { parts: [box([0.9, 0.7, 0.9], PALETTE.steel, 0.35)], footprint: [0.45, 0.45] };
    case "hazard":
      return { parts: [box([0.4, 0.1, 0.4], PALETTE.ember, 0.05)], footprint: [0.2, 0.2] };
    case "prop":
      return { parts: [box([0.2, 1, 0.2], PALETTE.wood, 0.5)], footprint: [0.1, 0.1] };
    case "env":
      return null;
  }
}

/**
 * A recognisable stand-in for any key, built from one baked mesh. The geometry id carries everything that
 * changes the shape: the resolved key, plus the theme for the families whose colours follow it.
 */
export function createBlockout(ctx: ModelContext): Object3D {
  const { kit, parsed } = ctx;
  const shape = shapeFor(ctx);
  const meta = {
    key: ctx.key,
    family: parsed.family,
    blockout: true,
    anchors: DEFAULT_ANCHORS[parsed.family],
    footprint: shape?.footprint ?? ([0, 0] as const),
    ...(shape?.layer ? { layer: shape.layer, pieces: shape.pieces ?? 1 } : {}),
  } as const;
  if (shape === null) {
    const empty = new Group();
    setModelMeta(empty, meta);
    return empty;
  }
  const themed = parsed.family === "station" || parsed.family === "tile";
  const id = themed ? `blockout:${ctx.key}|${ctx.variant.theme}` : `blockout:${ctx.key}`;
  const mesh = new Mesh(
    kit.geometries.get(id, () => bakeParts(shape.parts)),
    kit.materials.matte,
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  setModelMeta(mesh, meta);
  return mesh;
}
