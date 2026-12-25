import { Box3, Group, Mesh, Vector3, type Object3D } from "three";
import { setCookwareLiquid } from "../../cookware/liquid";
import { setStackCounts } from "../../cookware/stacks";
import {
  LEVEL_THEMES,
  STATION_TYPES,
  type LevelTheme,
  type ModelKey,
  type StationType,
} from "../../keys";
import { getModelMeta } from "../../meta";
import { createTargetHighlight } from "../../overlays/highlight";
import { setHeatActive } from "../../stations/heat";
import { floorGeometry, setGangplankState, THEME_SHAPES, wallGeometry } from "../../stations/tiles";
import { DIMENSIONS } from "../../style/proportions";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

/**
 * Stations and tiles in context. The `family` parameter picks the sheet (the only way to vary one view with the known
 * query keys):
 * - station: every station type in a row at game scale, no captions;
 * - container: the same row with the icons hidden, to judge silhouettes;
 * - cookware: the same row with cookware, plates and food on the stations, with captions;
 * - tile: each dynamic part in each state, and the tiles, with captions;
 * - env: a small kitchen of the theme with a chef for scale;
 * - item: the row tilted towards the camera, a low view of the fronts and icons;
 * - dish: every station with the target outline on it.
 */
const VIEW = "stations";
const STEP = 1.3;

function shade(object: Object3D): void {
  object.traverse((child) => {
    if (child instanceof Mesh && child.material !== undefined) {
      child.receiveShadow = true;
    }
  });
}

async function station(
  ctx: GalleryContext,
  type: StationType,
  variant: { ingredient?: "egg" | "bread" } = {},
): Promise<Object3D> {
  const model = await ctx.kit.registry.create(`station:${type}`, {
    theme: ctx.params.theme,
    ...variant,
  });
  shade(model);
  return model;
}

/** A floor of real tiles under the content, checkered A and B. */
function tileFloor(
  ctx: GalleryContext,
  content: Group,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
): void {
  const a = floorGeometry(ctx.kit, ctx.params.theme, false);
  const b = floorGeometry(ctx.kit, ctx.params.theme, true);
  for (let x = Math.floor(x0); x <= Math.ceil(x1); x += 1) {
    for (let z = Math.floor(z0); z <= Math.ceil(z1); z += 1) {
      const mesh = new Mesh((x + z) % 2 === 0 ? a : b, ctx.kit.materials.matte);
      mesh.position.set(x, 0, z);
      mesh.receiveShadow = true;
      content.add(mesh);
    }
  }
}

async function put(ctx: GalleryContext, on: Object3D, key: ModelKey): Promise<Object3D> {
  const item = await ctx.kit.registry.create(key, { theme: ctx.params.theme });
  const top = getModelMeta(on)?.anchors.top ?? [0, DIMENSIONS.counterTop, 0];
  item.position.set(top[0], top[1], top[2]);
  on.add(item);
  return item;
}

/** Puts something typical on each station, as in a game. */
async function dress(ctx: GalleryContext, type: StationType, model: Object3D): Promise<void> {
  switch (type) {
    case "counter":
      await put(ctx, model, "container:plate");
      break;
    case "board":
      await put(ctx, model, "ingredient:carrot:raw");
      break;
    case "stove": {
      const pot = await put(ctx, model, "cookware:pot");
      setCookwareLiquid(pot, "broth");
      setHeatActive(model, true);
      break;
    }
    case "grill":
      await put(ctx, model, "ingredient:pork:raw");
      setHeatActive(model, true);
      break;
    case "sink":
      setStackCounts(model, { plates: 2, bowls: 1 });
      setHeatActive(model, true);
      break;
    case "dish-rack":
      setStackCounts(model, { plates: 3, bowls: 2 });
      break;
    case "plate-stack":
      setStackCounts(model, { plates: 6, bowls: 0 });
      break;
    case "dirty-return":
      setStackCounts(model, { plates: 3, bowls: 1 });
      break;
    case "serving-window":
      await put(ctx, model, "container:plate");
      break;
    default:
      break;
  }
}

async function buildRow(ctx: GalleryContext, content: Group, mode: string): Promise<void> {
  const n = STATION_TYPES.length;
  for (const [i, type] of STATION_TYPES.entries()) {
    const model = await station(ctx, type);
    const x = (i - (n - 1) / 2) * STEP;
    model.position.set(x, 0, 0);
    if (mode === "container") {
      const icon = model.getObjectByName("icon");
      if (icon) icon.visible = false;
    }
    if (mode === "cookware") await dress(ctx, type, model);
    content.add(model);
    if (mode === "cookware") ctx.addLabel(type, new Vector3(x, 0, 0.75));
    if (mode === "dish") {
      const highlight = createTargetHighlight(ctx.kit);
      highlight.setSlot((i % 4) as 0 | 1 | 2 | 3);
      ctx.scene.add(highlight.root);
      content.updateMatrixWorld(true);
      highlight.setTarget(model);
    }
  }
  if (mode === "item") {
    // Tilting the row back towards the camera shows the fronts from about 20 degrees above the horizon.
    content.rotation.x = (-35 * Math.PI) / 180;
  }
}

interface StateCell {
  readonly label: string;
  readonly key: ModelKey;
  readonly apply?: (model: Object3D) => void;
}

const STATE_ROWS: readonly (readonly StateCell[])[] = [
  [
    { label: "stove off", key: "station:stove" },
    { label: "stove on", key: "station:stove", apply: (m) => setHeatActive(m, true) },
    { label: "grill off", key: "station:grill" },
    { label: "grill on", key: "station:grill", apply: (m) => setHeatActive(m, true) },
    { label: "sink empty", key: "station:sink" },
    {
      label: "sink 2+1 water",
      key: "station:sink",
      apply: (m) => {
        setStackCounts(m, { plates: 2, bowls: 1 });
        setHeatActive(m, true);
      },
    },
    {
      label: "sink full",
      key: "station:sink",
      apply: (m) => setStackCounts(m, { plates: 6, bowls: 4 }),
    },
  ],
  [
    {
      label: "plates 0",
      key: "station:plate-stack",
      apply: (m) => setStackCounts(m, { plates: 0, bowls: 0 }),
    },
    {
      label: "plates 1",
      key: "station:plate-stack",
      apply: (m) => setStackCounts(m, { plates: 1, bowls: 0 }),
    },
    { label: "plates 4", key: "station:plate-stack" },
    {
      label: "plates 10",
      key: "station:plate-stack",
      apply: (m) => setStackCounts(m, { plates: 10, bowls: 0 }),
    },
    {
      label: "bowls 0",
      key: "station:bowl-stack",
      apply: (m) => setStackCounts(m, { plates: 0, bowls: 0 }),
    },
    { label: "bowls 3", key: "station:bowl-stack" },
    {
      label: "bowls 8",
      key: "station:bowl-stack",
      apply: (m) => setStackCounts(m, { plates: 0, bowls: 8 }),
    },
  ],
  [
    { label: "return empty", key: "station:dirty-return" },
    {
      label: "return 2+1",
      key: "station:dirty-return",
      apply: (m) => setStackCounts(m, { plates: 2, bowls: 1 }),
    },
    {
      label: "return full",
      key: "station:dirty-return",
      apply: (m) => setStackCounts(m, { plates: 10, bowls: 8 }),
    },
    { label: "plank out", key: "tile:gangplank" },
    {
      label: "plank half",
      key: "tile:gangplank",
      apply: (m) => setGangplankState(m, 0.5, false, 0),
    },
    { label: "plank in", key: "tile:gangplank", apply: (m) => setGangplankState(m, 0, false, 0) },
    {
      label: "plank warning",
      key: "tile:gangplank",
      apply: (m) => setGangplankState(m, 1, true, 0.1),
    },
  ],
  [
    { label: "floor", key: "tile:floor" },
    { label: "wall", key: "tile:wall" },
    { label: "water", key: "tile:water" },
    { label: "crate egg", key: "station:crate" },
    { label: "crate bread", key: "station:crate" },
    { label: "crate rice", key: "station:crate" },
    { label: "trash", key: "station:trash" },
  ],
];
const CRATE_INGREDIENTS: Readonly<Record<string, "egg" | "bread" | "rice">> = {
  "crate egg": "egg",
  "crate bread": "bread",
  "crate rice": "rice",
};

async function buildStates(ctx: GalleryContext, content: Group): Promise<void> {
  const rowStep = 2.2;
  for (const [r, row] of STATE_ROWS.entries()) {
    for (const [c, cell] of row.entries()) {
      const ingredient = CRATE_INGREDIENTS[cell.label];
      const model = await ctx.kit.registry.create(cell.key, {
        theme: ctx.params.theme,
        ...(ingredient !== undefined ? { ingredient } : {}),
      });
      cell.apply?.(model);
      const x = (c - (row.length - 1) / 2) * 1.6;
      const z = (r - (STATE_ROWS.length - 1) / 2) * rowStep;
      model.position.set(x, 0, z);
      shade(model);
      content.add(model);
      ctx.addLabel(cell.label, new Vector3(x, 0, z + 0.8));
    }
  }
}

interface Placed {
  readonly type: StationType;
  readonly x: number;
  readonly z: number;
  /** Facing as in LevelStationLayout: 0 south, 1 east, 2 north, 3 west. */
  readonly facing?: 0 | 1 | 2 | 3;
  readonly dress?: (ctx: GalleryContext, model: Object3D) => Promise<void> | void;
}

const pot = async (ctx: GalleryContext, m: Object3D): Promise<void> => {
  setCookwareLiquid(await put(ctx, m, "cookware:pot"), "broth");
  setHeatActive(m, true);
};

/** Grid cells (x right, z towards the camera) of a 10 x 7 kitchen: walls round the edge, stations inside. */
const KITCHEN: readonly Placed[] = [
  { type: "crate", x: 1, z: 1 },
  { type: "counter", x: 2, z: 1, dress: async (c, m) => void (await put(c, m, "container:plate")) },
  {
    type: "board",
    x: 3,
    z: 1,
    dress: async (c, m) => void (await put(c, m, "ingredient:carrot:raw")),
  },
  { type: "stove", x: 4, z: 1, dress: pot },
  { type: "stove", x: 5, z: 1, dress: async (c, m) => void (await put(c, m, "cookware:pan")) },
  {
    type: "grill",
    x: 6,
    z: 1,
    dress: async (c, m) => {
      await put(c, m, "ingredient:pork:raw");
      setHeatActive(m, true);
    },
  },
  {
    type: "counter",
    x: 7,
    z: 1,
    dress: async (c, m) => void (await put(c, m, "cookware:steamer")),
  },
  {
    type: "sink",
    x: 8,
    z: 1,
    facing: 3,
    dress: (_c, m) => {
      setStackCounts(m, { plates: 2, bowls: 1 });
      setHeatActive(m, true);
    },
  },
  { type: "plate-stack", x: 8, z: 2, facing: 3 },
  {
    type: "dirty-return",
    x: 8,
    z: 3,
    facing: 3,
    dress: (_c, m) => setStackCounts(m, { plates: 3, bowls: 1 }),
  },
  {
    type: "serving-window",
    x: 8,
    z: 4,
    facing: 3,
    dress: async (c, m) => void (await put(c, m, "container:plate")),
  },
  { type: "counter", x: 8, z: 5, facing: 3 },
  // An island: a row facing north back to back with a row facing south.
  { type: "counter", x: 2, z: 3, facing: 2 },
  { type: "board", x: 3, z: 3, facing: 2 },
  { type: "bowl-stack", x: 4, z: 3, facing: 2 },
  { type: "counter", x: 2, z: 4 },
  { type: "counter", x: 3, z: 4, dress: async (c, m) => void (await put(c, m, "container:bowl")) },
  { type: "stove", x: 4, z: 4 },
  { type: "trash", x: 5, z: 4 },
];

/**
 * A small kitchen: walls round the edge, a back row of stations with cookware on them, a column of the dish stations
 * facing west, a back-to-back island and two chefs for scale. The floating restaurant has railings, and water with a
 * gangplank along the front.
 */
async function buildKitchen(ctx: GalleryContext, content: Group): Promise<void> {
  const theme = ctx.params.theme;
  const width = 10;
  const depth = 7;
  const x0 = -(width - 1) / 2;
  const z0 = -(depth - 1) / 2;
  const shape = THEME_SHAPES[theme];
  const onWater = shape.surroundings === "water";
  const wall = (x: number, z: number, height: number): void => {
    const mesh = new Mesh(wallGeometry(ctx.kit, theme, height), ctx.kit.materials.matte);
    mesh.position.set(x0 + x, 0, z0 + z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    content.add(mesh);
  };
  const heights = shape.walls;
  const front = depth - 1;
  for (let i = 0; i < width; i += 1) wall(i, 0, heights.back);
  for (let j = 1; j < front; j += 1) {
    wall(0, j, heights.side);
    wall(width - 1, j, heights.side);
  }
  for (let i = 0; i < width; i += 1) {
    if (onWater && i > 0 && i < width - 1) {
      const key = i === 4 ? "tile:gangplank" : "tile:water";
      const tile = await ctx.kit.registry.create(key, { theme });
      tile.position.set(x0 + i, 0, z0 + front);
      content.add(tile);
    } else {
      wall(i, front, heights.front);
    }
  }
  tileFloor(ctx, content, x0, x0 + width - 1, z0, z0 + front - (onWater ? 1 : 0));
  for (const cell of KITCHEN) {
    const model = await station(ctx, cell.type, cell.type === "crate" ? { ingredient: "egg" } : {});
    model.position.set(x0 + cell.x, 0, z0 + cell.z);
    model.rotation.y = ((cell.facing ?? 0) * Math.PI) / 2;
    await cell.dress?.(ctx, model);
    content.add(model);
  }
  const chefs: readonly [ModelKey, number, number, number][] = [
    ["chef:tomato", 4, 2.1, Math.PI],
    ["chef:basil", 6.9, 3.2, -Math.PI / 2],
  ];
  for (const [key, x, z, yaw] of chefs) {
    const chef = await ctx.kit.registry.create(key);
    chef.position.set(x0 + x, 0, z0 + z);
    chef.rotation.y = yaw;
    content.add(chef);
  }
}

async function build(ctx: GalleryContext): Promise<Box3> {
  const content = new Group();
  ctx.scene.add(content);
  const mode = ctx.params.family;
  if (mode === "tile") await buildStates(ctx, content);
  else if (mode === "env") await buildKitchen(ctx, content);
  else {
    await buildRow(ctx, content, mode);
    const n = STATION_TYPES.length;
    tileFloor(ctx, content, -((n - 1) / 2) * STEP - 1, ((n - 1) / 2) * STEP + 1, -1, 1);
  }
  ctx.scene.updateMatrixWorld(true);
  return new Box3().setFromObject(content);
}

const p = (name: string, params: Parameters<typeof preset>[2]): GalleryPreset =>
  preset(VIEW, name, params);
const WIDE = { width: 2400, height: 900 } as const;
const short: Record<LevelTheme, string> = {
  "starter-kitchen": "starter",
  "night-market": "night",
  "floating-restaurant": "floating",
  "busy-street": "street",
  "sky-balloons": "sky",
  "volcano-rim": "volcano",
  "test-kitchen": "test",
};

export const view: GalleryView = {
  name: VIEW,
  presets: [
    ...LEVEL_THEMES.flatMap((theme) => [
      p(`station-row-${short[theme]}`, { family: "station", theme, px: 70 }),
      p(`station-silhouettes-${short[theme]}`, { family: "container", theme, px: 70 }),
      preset(VIEW, `station-close-${short[theme]}`, { family: "cookware", theme, px: 120 }, WIDE),
      p(`station-kitchen-${short[theme]}`, { family: "env", theme, px: 70 }),
      preset(VIEW, `station-low-${short[theme]}`, { family: "item", theme, px: 120 }, WIDE),
    ]),
    p("station-states", { family: "tile", px: 80 }),
    p("station-states-night", { family: "tile", px: 80, theme: "night-market" }),
    p("station-outline", { family: "dish", px: 90, t: 0.3 }),
  ],
  build,
};
