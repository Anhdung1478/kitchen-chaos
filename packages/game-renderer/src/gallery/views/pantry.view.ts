import { Box3, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from "three";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

const PANTRY: readonly IngredientId[] = [
  "bread",
  "rice",
  "rice-noodles",
  "wheat-noodles",
  "rice-paper",
  "curry-block",
];
/** The near-white items (the egg comes from the proteins family and shows once registered), told apart by silhouette. */
const NEAR_WHITE_KEYS = [
  "ingredient:rice:raw",
  "ingredient:rice:cooked",
  "ingredient:rice-noodles:raw",
  "ingredient:rice-noodles:cooked",
  "ingredient:rice-paper:raw",
  "ingredient:egg:raw",
  "ingredient:egg:cooked:fry",
  "ingredient:egg:cooked:boil",
];
const RAW_KEYS = PANTRY.map((id) => `ingredient:${id}:raw`);
const COOKED_KEYS = PANTRY.filter((id) => INGREDIENT_LOOKS[id].includes("cooked")).map(
  (id) => `ingredient:${id}:cooked`,
);
/** At game scale the captions would cover the models, so they are left out. */
const LABEL_MAX_PX = 100;
/** One row per state, so a missing look (no cooked onion) leaves a gap. */
const STATES = ["raw", "cooked", "burnt"];
/** The near-white game-scale canvases are cropped to the floor, so a tile is about 50 px. */
const WHITE_SIZE = { width: 300, height: 170 };
const COLUMN = 0.9;
const ROW = 0.85;

interface Cell {
  readonly key: string;
  readonly col: number;
  readonly row: number;
}

/** The whole grid (one column per item, one row per look) or, when `keys` is given, those keys in one row. */
function cells(keys: readonly string[] | null): { cells: Cell[]; columns: number; rows: number } {
  if (keys !== null) {
    // Long lists wrap into two rows so the models stay large.
    const columns = keys.length > 5 ? Math.ceil(keys.length / 2) : keys.length;
    return {
      cells: keys.map((key, i) => ({ key, col: i % columns, row: Math.floor(i / columns) })),
      columns,
      rows: Math.ceil(keys.length / columns),
    };
  }
  const out: Cell[] = [];
  for (const [col, id] of PANTRY.entries()) {
    for (const look of INGREDIENT_LOOKS[id]) {
      out.push({
        key: `ingredient:${id}:${look}`,
        col,
        row: STATES.indexOf(look.split(":")[0] ?? ""),
      });
    }
  }
  return {
    cells: out,
    columns: PANTRY.length,
    rows: STATES.length,
  };
}

/** Every pantry look on one floor, or just the listed keys, for a zoomed look. */
async function build(ctx: GalleryContext): Promise<Box3> {
  const { kit, scene, params } = ctx;
  const layout = cells(params.keys);
  const content = new Group();
  scene.add(content);
  const floor = new Mesh(
    new PlaneGeometry(layout.columns * COLUMN + 0.6, layout.rows * ROW + 0.6),
    new MeshStandardMaterial({ color: THEMES[params.theme].floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  for (const cell of layout.cells) {
    const model = await kit.registry.create(cell.key, { theme: params.theme });
    const x = (cell.col - (layout.columns - 1) / 2) * COLUMN;
    const z = (cell.row - (layout.rows - 1) / 2) * ROW;
    model.position.set(x, 0, z);
    model.traverse((child) => {
      if (child instanceof Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    content.add(model);
    const blockout = getModelMeta(model)?.blockout === true;
    if (params.px === null || params.px > LABEL_MAX_PX) {
      ctx.addLabel(cell.key, new Vector3(x, 0, z + 0.36), { blockout });
    }
  }
  scene.updateMatrixWorld(true);
  return new Box3().setFromObject(content).union(new Box3().setFromObject(floor));
}

export const view: GalleryView = {
  name: "pantry",
  presets: [
    preset("pantry", "pantry-detail-raw", { px: 230, keys: RAW_KEYS }),
    preset("pantry", "pantry-detail-cooked", { px: 230, keys: COOKED_KEYS }),
    preset("pantry", "pantry-closeup", { px: 230 }),
    preset("pantry", "pantry-closeup-night", { px: 230, theme: "night-market" }),
    preset("pantry", "pantry-game-scale", { px: 50 }, { width: 900, height: 700 }),
    preset(
      "pantry",
      "pantry-game-scale-night",
      { px: 50, theme: "night-market" },
      { width: 900, height: 700 },
    ),
    preset("pantry", "pantry-white-game-scale", { px: 50, keys: NEAR_WHITE_KEYS }, WHITE_SIZE),
    preset(
      "pantry",
      "pantry-white-game-scale-night",
      { px: 50, theme: "night-market", keys: NEAR_WHITE_KEYS },
      WHITE_SIZE,
    ),
    preset(
      "pantry",
      "pantry-white-game-scale-floating",
      { px: 50, theme: "floating-restaurant", keys: NEAR_WHITE_KEYS },
      WHITE_SIZE,
    ),
    preset("pantry", "pantry-white-closeup", { px: 170, keys: NEAR_WHITE_KEYS }),
  ],
  build,
};
