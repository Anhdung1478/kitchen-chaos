import { Box3, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from "three";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

const PRODUCE: readonly IngredientId[] = [
  "carrot",
  "cucumber",
  "onion",
  "lettuce",
  "herbs",
  "potato",
];
const RAW_KEYS = PRODUCE.map((id) => `ingredient:${id}:raw`);
const CHOPPED_KEYS = PRODUCE.filter((id) => INGREDIENT_LOOKS[id].includes("chopped")).map(
  (id) => `ingredient:${id}:chopped`,
);
/** At game scale the captions would cover the models, so they are left out. */
const LABEL_MAX_PX = 100;
/** One row per state, so a missing look (no cooked onion) leaves a gap. */
const STATES = ["raw", "chopped", "cooked", "burnt"];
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
    return { cells: keys.map((key, col) => ({ key, col, row: 0 })), columns: keys.length, rows: 1 };
  }
  const out: Cell[] = [];
  for (const [col, id] of PRODUCE.entries()) {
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
    columns: PRODUCE.length,
    rows: STATES.length,
  };
}

/** Every produce look on one floor (the six tell-apart check), or just the listed keys, for a zoomed look. */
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
  name: "produce",
  presets: [
    preset("produce", "produce-detail-raw", { px: 230, keys: RAW_KEYS }),
    preset("produce", "produce-detail-chopped", { px: 230, keys: CHOPPED_KEYS }),
    preset("produce", "produce-closeup", { px: 230 }),
    preset("produce", "produce-closeup-night", { px: 230, theme: "night-market" }),
    preset("produce", "produce-game-scale", { px: 50 }, { width: 900, height: 700 }),
    preset(
      "produce",
      "produce-game-scale-night",
      { px: 50, theme: "night-market" },
      { width: 900, height: 700 },
    ),
  ],
  build,
};
