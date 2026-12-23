import type { PlayerCount } from "@kc/shared";
import type { CookwareId, IngredientId, LevelDef, StationType } from "../schema";
import { MAP_SYMBOLS } from "../stations";

export interface Pos {
  x: number;
  y: number;
}

export interface StationInfo {
  id: number; // 1-based, row-major after overrides (contracts.md §2.2)
  x: number;
  y: number;
  symbol: string;
  type: StationType;
  cookware: CookwareId | null;
  extinguisher: boolean;
  crateIngredient: IngredientId | null;
}

export interface ParsedGrid {
  width: number;
  height: number;
  rows: string[];
  at(x: number, y: number): string;
  spawns: (Pos | null)[];
  stations: StationInfo[];
}

function isCrateLetter(def: LevelDef, ch: string): boolean {
  return /^[a-z]$/.test(ch) && Object.hasOwn(def.crates, ch);
}

function isStationSymbol(def: LevelDef, ch: string): boolean {
  if (isCrateLetter(def, ch)) return true;
  return MAP_SYMBOLS[ch]?.kind === "station";
}

/** Applies profiles[String(playerCount)].extraStations (null = apply none). Throws on an invalid override. */
export function applyOverrides(def: LevelDef, playerCount: PlayerCount | null): string[] {
  const rows = [...def.grid];
  if (playerCount === null) return rows;
  const seen = new Set<string>();
  for (const { x, y, symbol } of def.profiles[`${playerCount}`].extraStations) {
    const where = `level "${def.id}" players ${playerCount}: override (${x},${y})`;
    const row = rows[y];
    if (row === undefined || x < 0 || x >= row.length) {
      throw new Error(`${where} is outside the grid`);
    }
    if (seen.has(`${x},${y}`))
      throw new Error(`${where.replace(" override", " duplicate override")}`);
    seen.add(`${x},${y}`);
    const ch = row.charAt(x);
    if (ch !== "C") {
      throw new Error(`${where} targets "${ch}", which is not a plain counter`);
    }
    if (!isStationSymbol(def, symbol)) {
      throw new Error(`${where} symbol "${symbol}" is not a station or crate`);
    }
    rows[y] = row.slice(0, x) + symbol + row.slice(x + 1);
  }
  return rows;
}

/** applyOverrides, then the parse of contracts.md §2.2 step 2. Throws on an unknown character. */
export function parseGrid(def: LevelDef, playerCount: PlayerCount | null): ParsedGrid {
  const rows = applyOverrides(def, playerCount);
  const width = rows[0]?.length ?? 0;
  const height = rows.length;
  const where = `level "${def.id}"`;
  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new Error(`${where}: row ${y} has length ${row.length}, expected ${width}`);
    }
  });
  const spawns: (Pos | null)[] = [null, null, null, null];
  const stations: StationInfo[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const ch = row.charAt(x);
      if (/^[a-z]$/.test(ch)) {
        const ingredient = def.crates[ch];
        if (ingredient === undefined || !Object.hasOwn(def.crates, ch)) {
          throw new Error(`${where}: unknown crate letter "${ch}" at (${x},${y})`);
        }
        stations.push({
          id: stations.length + 1,
          x,
          y,
          symbol: ch,
          type: "crate",
          cookware: null,
          extinguisher: false,
          crateIngredient: ingredient,
        });
        continue;
      }
      const entry = MAP_SYMBOLS[ch];
      if (entry === undefined) {
        throw new Error(`${where}: unknown symbol "${ch}" at (${x},${y})`);
      }
      if (entry.kind === "station") {
        stations.push({
          id: stations.length + 1,
          x,
          y,
          symbol: ch,
          type: entry.station,
          cookware: entry.cookware ?? null,
          extinguisher: entry.extinguisher ?? false,
          crateIngredient: null,
        });
      } else if (entry.kind === "spawn") {
        if (spawns[entry.spawnIndex] !== null) {
          throw new Error(`${where}: duplicate spawn "${ch}"`);
        }
        spawns[entry.spawnIndex] = { x, y };
      }
    }
  });
  return {
    width,
    height,
    rows,
    at: (x, y) => (rows[y] !== undefined && x >= 0 && x < width ? rows[y].charAt(x) : "#"),
    spawns,
    stations,
  };
}

/**
 * Walkable for chefs: ".", spawn digits 1-4 and the road ":"; "=" only when gangplankWalkable. A turning
 * plank "+" counts as walkable: it joins again within seconds, so nothing has to be handed over.
 */
export function isWalkable(ch: string, gangplankWalkable: boolean): boolean {
  if (ch === "=") return gangplankWalkable;
  if (ch === ":" || ch === "+") return true;
  return ch === "." || (ch >= "1" && ch <= "4" && ch.length === 1);
}

/** 4-neighbour flood fill over walkable tiles from the starts. Returns keys "x,y". */
export function flood(grid: ParsedGrid, starts: Pos[], gangplankWalkable: boolean): Set<string> {
  const seen = new Set<string>();
  const stack: Pos[] = [];
  const visit = (p: Pos): void => {
    const key = `${p.x},${p.y}`;
    if (seen.has(key) || !isWalkable(grid.at(p.x, p.y), gangplankWalkable)) return;
    seen.add(key);
    stack.push(p);
  };
  starts.forEach(visit);
  for (let p = stack.pop(); p !== undefined; p = stack.pop()) {
    visit({ x: p.x + 1, y: p.y });
    visit({ x: p.x - 1, y: p.y });
    visit({ x: p.x, y: p.y + 1 });
    visit({ x: p.x, y: p.y - 1 });
  }
  return seen;
}

/** Every walkable tile of the grid. */
export function walkableTiles(grid: ParsedGrid, gangplankWalkable: boolean): Pos[] {
  const out: Pos[] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      if (isWalkable(grid.at(x, y), gangplankWalkable)) out.push({ x, y });
    }
  }
  return out;
}
