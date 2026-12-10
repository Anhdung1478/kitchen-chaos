import {
  ALL_MODEL_KEYS,
  INGREDIENT_IDS,
  INGREDIENT_LOOKS,
  parseModelKey,
  type ModelKey,
} from "../keys";
import type { GalleryParams } from "./params";

export interface CatalogCell {
  key: ModelKey;
  label: string;
  col: number;
  row: number;
}

const MAX_COLUMNS = 8;

/** Balanced rows of at most MAX_COLUMNS: 6 keys make one row, 9 make two rows of 5. */
function flow(keys: readonly ModelKey[], firstRow: number): CatalogCell[] {
  const rows = Math.ceil(keys.length / MAX_COLUMNS);
  const columns = Math.ceil(keys.length / Math.max(rows, 1));
  return keys.map((key, i) => ({
    key,
    label: key,
    col: i % columns,
    row: firstRow + Math.floor(i / columns),
  }));
}

/** One row per ingredient that has a wanted look, one column per such look; rows without a wanted look are dropped. */
function ingredientRows(looks: GalleryParams["looks"]): CatalogCell[] {
  const cells: CatalogCell[] = [];
  let row = 0;
  for (const id of INGREDIENT_IDS) {
    const wanted = INGREDIENT_LOOKS[id].filter((look) => looks === "all" || looks.includes(look));
    if (wanted.length === 0) continue;
    wanted.forEach((look, col) => {
      const key = `ingredient:${id}:${look}`;
      cells.push({ key, label: key, col, row });
    });
    row += 1;
  }
  return cells;
}

/** The models the grid shows, in a stable order with a stable position each. */
export function catalog(params: GalleryParams): readonly CatalogCell[] {
  if (params.keys !== null) return flow(params.keys, 0);
  if (params.family === "ingredient") return ingredientRows(params.looks);
  if (params.family === "all") {
    const ingredients = ingredientRows(params.looks);
    const rows = ingredients.reduce((max, cell) => Math.max(max, cell.row + 1), 0);
    const others = ALL_MODEL_KEYS.filter((key) => parseModelKey(key)?.family !== "ingredient");
    return [...ingredients, ...flow(others, rows)];
  }
  return flow(
    ALL_MODEL_KEYS.filter((key) => parseModelKey(key)?.family === params.family),
    0,
  );
}
