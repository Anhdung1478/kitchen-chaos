import { Box3, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from "three";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

const PROTEINS: readonly IngredientId[] = [
  "pork",
  "beef",
  "chicken",
  "shrimp",
  "egg",
  "soup-bones",
];

/** Every key of the proteins whose look starts with `state` (so "cooked" takes cooked, cooked:fry and cooked:boil). */
function keysOf(state: string): string[] {
  return PROTEINS.flatMap((id) =>
    INGREDIENT_LOOKS[id]
      .filter((look) => look.startsWith(state))
      .map((look) => `ingredient:${id}:${look}`),
  );
}
/** At game scale the captions would cover the models, so they are left out. */
const LABEL_MAX_PX = 100;
const COLUMN = 0.9;
const ROW = 0.85;

interface Cell {
  readonly key: string;
  readonly col: number;
  readonly row: number;
}

/**
 * One row per state, so a missing look (no cooked beef) leaves a gap. The fried egg has its own row under "cooked", and
 * `cooked:boil` is left out of the grid (the egg's plain `cooked` look is the same model); the state sheets show both.
 */
const ROWS = ["raw", "chopped", "cooked", "cooked:fry", "burnt"];

/** The whole grid (one column per protein, one row per state) or, when `keys` is given, those keys in one row. */
function cells(keys: readonly string[] | null): { cells: Cell[]; columns: number; rows: number } {
  if (keys !== null) {
    return { cells: keys.map((key, col) => ({ key, col, row: 0 })), columns: keys.length, rows: 1 };
  }
  const out: Cell[] = [];
  for (const [col, id] of PROTEINS.entries()) {
    for (const look of INGREDIENT_LOOKS[id]) {
      const row = ROWS.indexOf(look);
      if (row >= 0) out.push({ key: `ingredient:${id}:${look}`, col, row });
    }
  }
  return { cells: out, columns: PROTEINS.length, rows: ROWS.length };
}

/** Every protein look on one floor (the six tell-apart check), or just the listed keys, for a zoomed look. */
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
  name: "proteins",
  presets: [
    preset("proteins", "proteins-raw", { px: 230, keys: keysOf("raw") }),
    preset("proteins", "proteins-chopped", { px: 230, keys: keysOf("chopped") }),
    preset("proteins", "proteins-cooked", { px: 230, keys: keysOf("cooked") }),
    preset("proteins", "proteins-burnt", { px: 230, keys: keysOf("burnt") }),
    preset("proteins", "proteins-closeup", { px: 190 }),
    preset("proteins", "proteins-closeup-night", { px: 190, theme: "night-market" }),
    preset("proteins", "proteins-game-scale", { px: 50 }, { width: 900, height: 700 }),
    preset(
      "proteins",
      "proteins-game-scale-night",
      { px: 50, theme: "night-market" },
      { width: 900, height: 700 },
    ),
  ],
  build,
};
