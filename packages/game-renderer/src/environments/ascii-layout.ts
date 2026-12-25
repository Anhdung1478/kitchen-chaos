import type { IngredientId, LevelTheme, StationType, TileType } from "../keys.js";
import type { LevelLayout, LevelStationLayout } from "../types.js";

const TILE_SYMBOLS: Readonly<Record<string, TileType>> = {
  "#": "wall",
  ".": "floor",
  "1": "floor",
  "2": "floor",
  "3": "floor",
  "4": "floor",
  "~": "water",
  "=": "gangplank",
  ":": "road",
  H: "gate",
  "+": "plank",
};

const STATION_SYMBOLS: Readonly<Record<string, StationType>> = {
  C: "counter",
  X: "counter",
  B: "board",
  U: "stove",
  F: "stove",
  M: "stove",
  S: "stove",
  G: "grill",
  K: "sink",
  R: "dish-rack",
  P: "plate-stack",
  W: "bowl-stack",
  D: "dirty-return",
  O: "serving-window",
  T: "trash",
};

const isCrateLetter = (symbol: string): boolean => symbol >= "a" && symbol <= "z";

/**
 * A layout from an ASCII grid (legend in game-design.md §4; a lowercase letter is a crate of `crates[letter]`).
 * Station ids follow contracts §2.2 with no player-count overrides: row by row, then column by column, every station
 * character (plain counters included) takes the next id, the first being 1. A station cell's tile is "floor".
 * Facing is left out (the level builder infers it). The grid cannot say where lanes run or planks turn: give them in
 * `moving`. Throws on an unknown symbol or ragged rows.
 * For development, tests and the gallery only: the game builds its layout from game-core's level runtime.
 */
export function layoutFromAscii(
  theme: LevelTheme,
  rows: readonly string[],
  crates: Readonly<Record<string, IngredientId>>,
  moving: Pick<LevelLayout, "lanes" | "planks"> = {},
): LevelLayout {
  const width = rows[0]?.length ?? 0;
  if (width === 0) throw new Error("layoutFromAscii: the grid is empty");
  const tiles: TileType[] = [];
  const stations: LevelStationLayout[] = [];
  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new Error(
        `layoutFromAscii: ragged rows (row ${y} has ${row.length} cells, not ${width})`,
      );
    }
    for (let x = 0; x < width; x += 1) {
      const symbol = row.charAt(x);
      const tile = TILE_SYMBOLS[symbol];
      if (tile !== undefined) {
        tiles.push(tile);
        continue;
      }
      const type = STATION_SYMBOLS[symbol];
      const ingredient = isCrateLetter(symbol) ? crates[symbol] : undefined;
      if (type === undefined && ingredient === undefined) {
        throw new Error(`layoutFromAscii: unknown symbol "${symbol}" at (${x}, ${y})`);
      }
      tiles.push("floor");
      const id = stations.length + 1;
      stations.push(
        ingredient !== undefined
          ? { id, type: "crate", x, y, ingredient }
          : { id, type: type ?? "counter", x, y },
      );
    }
  });
  const { lanes, planks } = moving;
  return {
    theme,
    width,
    height: rows.length,
    tiles,
    stations,
    ...(lanes ? { lanes } : {}),
    ...(planks ? { planks } : {}),
  };
}
