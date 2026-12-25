import type {
  Direction,
  EnvMechanicId,
  IngredientId,
  LevelDef,
  MapSymbolDef,
  StationType,
  TileType,
  TurningPlank,
} from "@kc/game-content";
import type { PlayerCount } from "@kc/shared";
import { content } from "../content";
import { createCollisionWorld } from "../physics";
import type {
  InitialEquipment,
  LevelRuntime,
  PlankRuntime,
  StationInstance,
  TilePos,
} from "./types";

/** What one map character is, after the legend and the crate letters are applied. */
type Resolved =
  | { kind: "def"; def: MapSymbolDef }
  | { kind: "crate"; ingredient: IngredientId }
  | { kind: "unknown" };

function resolve(def: LevelDef, ch: string): Resolved {
  const symbols = content().mapSymbols;
  if (Object.hasOwn(symbols, ch)) {
    const entry = symbols[ch];
    if (entry !== undefined) return { kind: "def", def: entry };
  }
  if (/^[a-z]$/.test(ch) && Object.hasOwn(def.crates, ch)) {
    const ingredient = def.crates[ch];
    if (ingredient !== undefined) return { kind: "crate", ingredient };
  }
  return { kind: "unknown" };
}

function isStationSymbol(def: LevelDef, ch: string): boolean {
  const r = resolve(def, ch);
  return r.kind === "crate" || (r.kind === "def" && r.def.kind === "station");
}

type Fail = (reason: string) => never;

/** Step 1 of contracts §2.2: copy the grid and apply the profile's overrides in list order. */
function applyOverrides(def: LevelDef, playerCount: PlayerCount, fail: Fail): string[] {
  const rows = [...def.grid];
  const seen = new Set<string>();
  const profile = def.profiles[`${playerCount}`];
  profile.extraStations.forEach(({ x, y, symbol }, i) => {
    const where = `override ${i} at (${x},${y}) with players ${playerCount}`;
    const row = rows[y];
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      row === undefined ||
      x < 0 ||
      x >= row.length
    ) {
      fail(`${where}: position is outside the grid (rule: override target must be in bounds)`);
    }
    const key = `${x},${y}`;
    if (seen.has(key)) {
      fail(
        `${where}: tile is overridden twice (rule: a tile may be overridden once per player count)`,
      );
    }
    seen.add(key);
    const current = row.charAt(x);
    if (current !== "C") {
      fail(
        `${where}: target is "${current}" (rule: an override may only replace a plain counter "C")`,
      );
    }
    if (!isStationSymbol(def, symbol)) {
      fail(
        `${where}: replacement "${symbol}" is not a station symbol or a crate letter (rule: override symbol must be a station or crate)`,
      );
    }
    rows[y] = row.slice(0, x) + symbol + row.slice(x + 1);
  });
  return rows;
}

function stationTypeOf(r: Resolved): StationType | null {
  if (r.kind === "crate") return "crate";
  if (r.kind === "def" && r.def.kind === "station") return r.def.station;
  return null;
}

/** The tiles that stand for a mechanic: each needs one of these in the level's environment. */
const TILE_MECHANICS: Readonly<Partial<Record<TileType, readonly EnvMechanicId[]>>> = {
  gangplank: ["gangplank"],
  road: ["cars"],
  gate: ["walkers", "cars"],
  plank: ["turning-planks"],
};

/** One tile in a direction; north is y − 1. */
const UNIT_STEP: Readonly<Record<Direction, TilePos>> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

/**
 * Where a plank joins: in a direction whose tiles pivot + i · step (i < length) are all plank tiles
 * and whose next tile is a basket's floor (no station).
 */
function plankRuntime(
  def: TurningPlank,
  tileAt: (x: number, y: number) => TileType | null,
  isBasketFloor: (x: number, y: number) => boolean,
): PlankRuntime {
  const joins = def.directions.map((direction) => {
    const step = UNIT_STEP[direction];
    const tiles: TilePos[] = [];
    for (let i = 0; i < def.length; i++) {
      const pos = { x: def.pivot.x + i * step.x, y: def.pivot.y + i * step.y };
      if (tileAt(pos.x, pos.y) !== "plank") return null;
      tiles.push(pos);
    }
    const end = { x: def.pivot.x + def.length * step.x, y: def.pivot.y + def.length * step.y };
    return isBasketFloor(end.x, end.y) ? tiles : null;
  });
  return { def, joins };
}

/** Pure. Applies the profile's extraStations for playerCount, then parses as in contracts §2.2. */
export function loadLevel(def: LevelDef, playerCount: PlayerCount): LevelRuntime {
  const fail: Fail = (reason) => {
    throw new Error(`loadLevel(${def.id}): ${reason}`);
  };

  // Shape: at least one row, all rows the same length.
  const first = def.grid[0];
  if (first === undefined) fail("grid has no rows (rule: at least one row)");
  if (first.length === 0) fail("row 0 is empty (rule: rows must not be empty)");
  const width = first.length;
  def.grid.forEach((row, y) => {
    if (row.length !== width) {
      fail(`row ${y} has length ${row.length}, expected ${width} (rule: all rows the same length)`);
    }
  });
  const height = def.grid.length;

  const rows = applyOverrides(def, playerCount, fail);
  const gangplankDef = def.environment.find((m) => m.id === "gangplank");
  const stationTypes = content().stationTypes;

  const tiles: TileType[] = [];
  const stationIdAt: number[] = [];
  const stations: StationInstance[] = [];
  const spawns: (TilePos | null)[] = [null, null, null, null];
  const dynamicTiles: LevelRuntime["dynamicTiles"] = [];
  const initialEquipment: InitialEquipment[] = [];

  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const ch = row.charAt(x);
      const r = resolve(def, ch);
      if (r.kind === "unknown") {
        fail(
          `unknown symbol "${ch}" at (${x},${y}) (rule: every character is a legend symbol or a crate letter)`,
        );
      }
      let tile: TileType = "floor";
      let id = 0;
      if (r.kind === "def" && r.def.kind === "tile") {
        tile = r.def.tile;
        const needed = TILE_MECHANICS[tile];
        if (needed !== undefined && !def.environment.some((m) => needed.includes(m.id))) {
          const names = needed.join(" or ");
          fail(
            `"${ch}" at (${x},${y}) needs a ${names} environment mechanic (rule: ${ch} only with ${names})`,
          );
        }
        if (tile === "gangplank") dynamicTiles.push({ pos: { x, y }, mechanic: "gangplank" });
        if (tile === "plank") dynamicTiles.push({ pos: { x, y }, mechanic: "turning-planks" });
      } else if (r.kind === "def" && r.def.kind === "spawn") {
        const index = r.def.spawnIndex;
        const prev = spawns[index];
        if (prev !== null && prev !== undefined) {
          fail(
            `spawn "${ch}" appears twice, at (${prev.x},${prev.y}) and (${x},${y}) (rule: each spawn exactly once)`,
          );
        }
        spawns[index] = { x, y };
      }
      const type = stationTypeOf(r);
      if (type !== null) {
        if (!Object.hasOwn(stationTypes, type)) {
          fail(
            `station type "${type}" of "${ch}" at (${x},${y}) is not defined by the content (rule: station types come from content)`,
          );
        }
        id = stations.length + 1;
        stations.push({
          id,
          type,
          x,
          y,
          symbol: ch,
          crateIngredient: r.kind === "crate" ? r.ingredient : null,
          itemId: null,
          clean: 0,
          rackPlates: 0,
          rackBowls: 0,
          dirtyPlates: 0,
          dirtyBowls: 0,
          workTicks: 0,
          fire: null,
        });
        if (r.kind === "def" && r.def.kind === "station") {
          if (r.def.cookware !== undefined)
            initialEquipment.push({ stationId: id, def: r.def.cookware });
          else if (r.def.extinguisher === true)
            initialEquipment.push({ stationId: id, def: "extinguisher" });
        }
      }
      tiles.push(tile);
      stationIdAt.push(id);
    }
  });

  const finalSpawns: TilePos[] = [];
  spawns.forEach((p, i) => {
    if (p === null) fail(`spawn "${i + 1}" is missing (rule: each spawn exactly once)`);
    else finalSpawns.push(p);
  });

  const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;
  const tileAt = (x: number, y: number): TileType | null =>
    inBounds(x, y) ? (tiles[y * width + x] ?? null) : null;
  const planksDef = def.environment.find((m) => m.id === "turning-planks");
  const planks = (planksDef?.planks ?? []).map((plank) =>
    plankRuntime(
      plank,
      tileAt,
      (x, y) => tileAt(x, y) === "floor" && stationIdAt[y * width + x] === 0,
    ),
  );
  // Before play begins every plank rests in its first direction.
  const joinedAtStart = new Set<number>();
  for (const { joins } of planks) {
    for (const { x, y } of joins[0] ?? []) joinedAtStart.add(y * width + x);
  }

  const startsExtended = gangplankDef?.startsExtended ?? true;
  const world = createCollisionWorld(width, height, (x, y) => {
    const i = y * width + x;
    const t = tiles[i];
    if (t === "wall" || t === "water" || t === "gate") return true;
    if (t === "plank") return !joinedAtStart.has(i);
    if (t === "gangplank" && !startsExtended) return true;
    return stationIdAt[i] !== 0;
  });

  return {
    def,
    playerCount,
    width,
    height,
    tiles,
    stationIdAt,
    stations,
    spawns: finalSpawns,
    dynamicTiles,
    planks,
    initialEquipment,
    world,
  };
}
