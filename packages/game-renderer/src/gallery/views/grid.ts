import {
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
} from "three";
import {
  COOKWARE_IDS,
  CONTAINER_IDS,
  EQUIPMENT_IDS,
  LEVEL_IDS,
  STATION_TYPES,
  TILE_TYPES,
} from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { catalog } from "../catalog";
import { formatGalleryParams, GALLERY_LOOKS, type GalleryParams } from "../params";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

/** Between columns. Rows are further apart so a label never covers the model behind it. */
const SPACING = 1.4;
const ROW_SPACING = 1.9;
/** With a counter under every model the cell is taller. */
const ROW_SPACING_ON_COUNTER = 2.6;
/** Where a label sits in front of its cell, in world units. */
const LABEL_OFFSET = 0.62;
/** Share of the canvas height the content may use, a little under 1 for the game's HUD bands. */
const USABLE = 0.8;
const SIN_ELEVATION = Math.sin((55 * Math.PI) / 180);
const COUNTER_KEY = "station:counter";
const COUNTER_TOP_FALLBACK = 0.62;

/** Families that make sense on a counter: things a chef carries. */
const CARRIED = new Set(["ingredient", "cookware", "container", "item", "dish"]);

/** The number of side-by-side blocks that makes `rows` x `cols` cells closest to the canvas shape. */
function blockCount(rows: number, cols: number, canvasAspect: number, rowSpacing: number): number {
  let best = 1;
  let bestError = Infinity;
  for (let blocks = 1; blocks <= Math.max(rows, 1); blocks += 1) {
    const rowsPer = Math.ceil(rows / blocks);
    const width = (blocks * cols + (blocks - 1)) * SPACING;
    const height = rowsPer * rowSpacing * SIN_ELEVATION + 1;
    const error = Math.abs(Math.log(width / height / (canvasAspect * USABLE)));
    if (error < bestError - 1e-9) {
      best = blocks;
      bestError = error;
    }
  }
  return best;
}

function shade(object: Object3D, cast: boolean): void {
  object.traverse((child) => {
    if (child instanceof Mesh) {
      child.castShadow = cast;
      child.receiveShadow = true;
    }
  });
}

async function build(ctx: GalleryContext): Promise<Box3> {
  const { kit, scene, camera, params } = ctx;
  const cells = catalog(params);
  const rows = cells.reduce((max, c) => Math.max(max, c.row + 1), 0);
  const cols = cells.reduce((max, c) => Math.max(max, c.col + 1), 0);
  const aspect = (camera.right - camera.left) / (camera.top - camera.bottom);
  const rowSpacing = params.onCounter ? ROW_SPACING_ON_COUNTER : ROW_SPACING;
  const blocks = blockCount(rows, cols, aspect, rowSpacing);
  const rowsPer = Math.max(Math.ceil(rows / blocks), 1);
  const totalCols = Math.max(blocks * cols + (blocks - 1), 1);
  const variant = { theme: params.theme };

  const content = new Group();
  scene.add(content);

  const floor = new Mesh(
    new PlaneGeometry(totalCols * SPACING + 1, rowsPer * rowSpacing + 1),
    new MeshStandardMaterial({ color: THEMES[params.theme].floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // One counter template; every cell clones it.
  let counterTop = COUNTER_TOP_FALLBACK;
  if (params.onCounter) {
    const sample = await kit.registry.create(COUNTER_KEY, variant);
    counterTop = getModelMeta(sample)?.anchors.top?.[1] ?? COUNTER_TOP_FALLBACK;
  }

  for (const cell of cells) {
    const block = Math.floor(cell.row / rowsPer);
    const x = (block * (cols + 1) + cell.col - (totalCols - 1) / 2) * SPACING;
    const z = ((cell.row % rowsPer) - (rowsPer - 1) / 2) * rowSpacing;
    const model = await kit.registry.create(cell.key, variant);
    const meta = getModelMeta(model);
    const onCounter = params.onCounter && CARRIED.has(meta?.family ?? "");
    if (onCounter) {
      const counter = await kit.registry.create(COUNTER_KEY, variant);
      counter.position.set(x, 0, z);
      shade(counter, true);
      content.add(counter);
      model.position.set(x, counterTop, z);
    } else {
      model.position.set(x, 0, z);
    }
    shade(model, true);
    content.add(model);
    const blockout = meta?.blockout === true;
    ctx.addLabel(
      blockout ? `${cell.label} (blockout)` : cell.label,
      new Vector3(x, 0, z + LABEL_OFFSET),
      { blockout },
    );
  }

  scene.updateMatrixWorld(true);
  return new Box3().setFromObject(content).union(new Box3().setFromObject(floor));
}

/** Frozen at t=0 (formatGalleryParams leaves a zero time out, so it is appended; every preset sets px), 1600 x 900. */
const timed = (name: string, p: Partial<GalleryParams>): GalleryPreset => ({
  name,
  params: `${formatGalleryParams(p)}&t=0`,
  width: 1600,
  height: 900,
});

const GRID_PRESETS: readonly GalleryPreset[] = [
  timed("ingredients-raw", { family: "ingredient", looks: ["raw"], px: 90 }),
  timed("ingredients-chopped", { family: "ingredient", looks: ["chopped"], px: 90 }),
  timed("ingredients-cooked", {
    family: "ingredient",
    looks: GALLERY_LOOKS.filter((look) => look.startsWith("cooked")),
    px: 90,
  }),
  timed("ingredients-burnt", { family: "ingredient", looks: ["burnt"], px: 90 }),
  timed("ingredients-real-scale", { family: "ingredient", onCounter: true, px: 50 }),
  timed("ingredients-night-market", {
    family: "ingredient",
    onCounter: true,
    px: 50,
    theme: "night-market",
  }),
  timed("ingredients-floating", {
    family: "ingredient",
    onCounter: true,
    px: 50,
    theme: "floating-restaurant",
  }),
  timed("chefs", { family: "chef", px: 90 }),
  timed("cookware", {
    keys: [
      ...COOKWARE_IDS.map((id) => `cookware:${id}`),
      ...CONTAINER_IDS.map((id) => `container:${id}`),
      ...CONTAINER_IDS.map((id) => `container:${id}:dirty`),
      ...EQUIPMENT_IDS.map((id) => `item:${id}`),
    ],
    px: 90,
  }),
  timed("dishes", { family: "dish", px: 90 }),
  timed("dishes-real-scale", { family: "dish", onCounter: true, px: 50 }),
  ...LEVEL_IDS.map((theme) =>
    timed(`stations-${theme}`, {
      keys: [
        ...STATION_TYPES.map((id) => `station:${id}`),
        ...TILE_TYPES.map((id) => `tile:${id}`),
      ],
      theme,
      px: 70,
    }),
  ),
];

export const gridView: GalleryView = { name: "grid", presets: GRID_PRESETS, build };
