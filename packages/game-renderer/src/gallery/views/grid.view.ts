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
  LEVEL_THEMES,
  STATION_TYPES,
  TILE_TYPES,
} from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { catalog } from "../catalog";
import { GALLERY_LOOKS } from "../params";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

/** Between columns. Rows are further apart so a label never covers the model behind it. */
export const GRID_SPACING = 1.4;
const ROW_SPACING = 1.9;
/** With a counter under every model the cell is taller. */
const ROW_SPACING_ON_COUNTER = 2.6;
/** Stations stand up to 1.5 tall (the serving window): the row behind needs room for its labels. */
const ROW_SPACING_STATIONS = 2.4;
/** Where a label sits in front of its cell, in world units. */
const LABEL_OFFSET = 0.62;
/** Share of the canvas height the content may use, a little under 1 for the game's HUD bands. */
const USABLE = 0.8;
const SIN_ELEVATION = Math.sin((55 * Math.PI) / 180);
const COUNTER_KEY = "station:counter";
const COUNTER_TOP_FALLBACK = 0.62;

/** Families that make sense on a counter: things a chef carries. */
const CARRIED = new Set([
  "ingredient",
  "filled-bread",
  "plated-bread",
  "cookware",
  "container",
  "item",
  "dish",
]);

/** The number of side-by-side blocks that makes `rows` x `cols` cells closest to the canvas shape. */
function blockCount(rows: number, cols: number, canvasAspect: number, rowSpacing: number): number {
  let best = 1;
  let bestError = Infinity;
  for (let blocks = 1; blocks <= Math.max(rows, 1); blocks += 1) {
    const rowsPer = Math.ceil(rows / blocks);
    const width = (blocks * cols + (blocks - 1)) * GRID_SPACING;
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
  const hasStations = cells.some((c) => c.key.startsWith("station:"));
  const rowSpacing = params.onCounter
    ? ROW_SPACING_ON_COUNTER
    : hasStations
      ? ROW_SPACING_STATIONS
      : ROW_SPACING;
  const blocks = blockCount(rows, cols, aspect, rowSpacing);
  const rowsPer = Math.max(Math.ceil(rows / blocks), 1);
  const totalCols = Math.max(blocks * cols + (blocks - 1), 1);
  const variant = { theme: params.theme };

  const content = new Group();
  scene.add(content);

  const floor = new Mesh(
    new PlaneGeometry(totalCols * GRID_SPACING + 1, rowsPer * rowSpacing + 1),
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
    const x = (block * (cols + 1) + cell.col - (totalCols - 1) / 2) * GRID_SPACING;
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
    } else if (meta?.family === "tile") {
      // Floor and water tiles sit at or below y 0, under the sheet's own floor: lift each onto it.
      model.position.set(x, 0, z);
      model.updateMatrixWorld(true);
      const bottom = new Box3().setFromObject(model, true).min.y;
      model.position.y = Number.isFinite(bottom) ? 0.002 - bottom : 0;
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

const p = (name: string, params: Parameters<typeof preset>[2]): GalleryPreset =>
  preset("grid", name, params);

const GRID_PRESETS: readonly GalleryPreset[] = [
  p("ingredients-raw", { family: "ingredient", looks: ["raw"], px: 90 }),
  p("ingredients-chopped", { family: "ingredient", looks: ["chopped"], px: 90 }),
  p("ingredients-cooked", {
    family: "ingredient",
    looks: GALLERY_LOOKS.filter((look) => look.startsWith("cooked")),
    px: 90,
  }),
  p("ingredients-burnt", { family: "ingredient", looks: ["burnt"], px: 90 }),
  p("ingredients-real-scale", { family: "ingredient", onCounter: true, px: 50 }),
  p("ingredients-night-market", {
    family: "ingredient",
    onCounter: true,
    px: 50,
    theme: "night-market",
  }),
  p("ingredients-floating", {
    family: "ingredient",
    onCounter: true,
    px: 50,
    theme: "floating-restaurant",
  }),
  p("chefs", { family: "chef", px: 90 }),
  p("cookware", {
    keys: [
      ...COOKWARE_IDS.map((id) => `cookware:${id}`),
      ...CONTAINER_IDS.map((id) => `container:${id}`),
      ...CONTAINER_IDS.map((id) => `container:${id}:dirty`),
      ...EQUIPMENT_IDS.map((id) => `item:${id}`),
    ],
    px: 90,
  }),
  p("dishes", { family: "dish", px: 90 }),
  p("filled-bread", { family: "filled-bread", px: 110 }),
  p("filled-bread-real-scale", { family: "filled-bread", onCounter: true, px: 50 }),
  p("plated-bread", { family: "plated-bread", px: 110 }),
  p("dishes-real-scale", { family: "dish", onCounter: true, px: 50 }),
  ...LEVEL_THEMES.map((theme) =>
    p(`stations-${theme}`, {
      keys: [
        ...STATION_TYPES.map((id) => `station:${id}`),
        ...TILE_TYPES.map((id) => `tile:${id}`),
      ],
      theme,
      px: 70,
    }),
  ),
];

export const view: GalleryView = { name: "grid", presets: GRID_PRESETS, build };
