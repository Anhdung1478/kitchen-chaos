/**
 * The checks of docs/plans/milestone-12.md, section B7, for the streets, the balloons and the
 * volcano. Each returns problem strings, empty when the level is sound.
 */
import { PLAYER_COUNTS } from "@kc/shared";
import type {
  CarLane,
  CarsDef,
  Direction,
  EruptionDef,
  LevelDef,
  TurningPlank,
  TurningPlanksDef,
  WalkerRoute,
  WalkersDef,
} from "../schema";
import { TUNING } from "../tuning";
import { VEHICLES } from "../vehicles";
import { parseGrid, type ParsedGrid, type Pos } from "./grid";

const TICKS_PER_SECOND = 60;
const MIN_WALKER_SPACING = 0.7;
const MIN_WALKER_CAR_GAP = 0.5;
const MAX_JOIN_WAIT_SECONDS = 20;
const CANDIDATES_PER_EMBER = 4;
const EPSILON = 1e-9;

const key = (p: Pos): string => `${p.x},${p.y}`;
const show = (p: Pos): string => `(${p.x},${p.y})`;
const neighbours = (p: Pos): Pos[] => [
  { x: p.x + 1, y: p.y },
  { x: p.x - 1, y: p.y },
  { x: p.x, y: p.y + 1 },
  { x: p.x, y: p.y - 1 },
];
const isFloor = (ch: string): boolean => /^[.1-4]$/.test(ch);
const isSky = (ch: string): boolean => ch === "~" || ch === "+";

const walkersOf = (level: LevelDef): WalkersDef | undefined =>
  level.environment.find((e): e is WalkersDef => e.id === "walkers");
const carsOf = (level: LevelDef): CarsDef | undefined =>
  level.environment.find((e): e is CarsDef => e.id === "cars");
const planksOf = (level: LevelDef): TurningPlanksDef | undefined =>
  level.environment.find((e): e is TurningPlanksDef => e.id === "turning-planks");
const eruptionOf = (level: LevelDef): EruptionDef | undefined =>
  level.environment.find((e): e is EruptionDef => e.id === "eruption");

function tilesWhere(g: ParsedGrid, pred: (ch: string) => boolean): Pos[] {
  const out: Pos[] = [];
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) if (pred(g.at(x, y))) out.push({ x, y });
  }
  return out;
}

/** The 4-connected components of a set of tiles. */
function components(tiles: readonly Pos[]): Set<string>[] {
  const left = new Map(tiles.map((p) => [key(p), p]));
  const out: Set<string>[] = [];
  for (const start of tiles) {
    if (!left.delete(key(start))) continue;
    const found = new Set([key(start)]);
    const todo = [start];
    for (let p = todo.pop(); p !== undefined; p = todo.pop()) {
      for (const n of neighbours(p)) {
        if (!left.delete(key(n))) continue;
        found.add(key(n));
        todo.push(n);
      }
    }
    out.push(found);
  }
  return out;
}

// ---- routes and lanes ---------------------------------------------------------------------------

/** The tiles of a route in walking order. Each leg of the path is straight along x or y. */
function routeTiles(route: WalkerRoute): Pos[] {
  const out: Pos[] = [...route.path.slice(0, 1)];
  route.path.slice(1).forEach((to, i) => {
    const from = route.path[i] ?? to;
    const dx = Math.sign(to.x - from.x);
    const dy = Math.sign(to.y - from.y);
    const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
    for (let k = 1; k <= length; k++) out.push({ x: from.x + dx * k, y: from.y + dy * k });
  });
  return out;
}

/** The tiles of a lane from one end of the grid to the other. */
function laneTiles(g: ParsedGrid, lane: CarLane): Pos[] {
  const length = lane.axis === "x" ? g.width : g.height;
  return Array.from({ length }, (_, i) =>
    lane.axis === "x" ? { x: i, y: lane.at } : { x: lane.at, y: i },
  );
}

/**
 * ":" appears exactly where a lane runs, and each lane runs from a gate to a gate over road only. "H"
 * appears exactly at the ends of routes and lanes, on the border. A route starts and ends at a gate,
 * runs over floor or road, never over a spawn, and enters no tile twice.
 */
export function checkRoadsAndGates(level: LevelDef): string[] {
  const g = parseGrid(level, null);
  const problems: string[] = [];
  const road = new Set<string>();
  const ends = new Set<string>();

  (carsOf(level)?.lanes ?? []).forEach((lane, i) => {
    const tiles = laneTiles(g, lane);
    tiles.forEach((p, at) => {
      const end = at === 0 || at === tiles.length - 1;
      (end ? ends : road).add(key(p));
      const want = end ? "H" : ":";
      if (g.at(p.x, p.y) !== want) {
        problems.push(
          `${level.id}: lane ${i + 1} has "${g.at(p.x, p.y)}" at ${show(p)}, needs "${want}"`,
        );
      }
    });
  });

  (walkersOf(level)?.routes ?? []).forEach((route, i) => {
    const name = `${level.id}: route ${i + 1}`;
    const tiles = routeTiles(route);
    const seen = new Set<string>();
    tiles.forEach((p, at) => {
      const ch = g.at(p.x, p.y);
      if (at === 0 || at === tiles.length - 1) {
        ends.add(key(p));
        if (ch !== "H") problems.push(`${name} ends at ${show(p)} on "${ch}", not on a gate`);
      } else if (ch !== ":" && ch !== ".") {
        problems.push(`${name} runs over "${ch}" at ${show(p)}`);
      }
      if (seen.has(key(p))) problems.push(`${name} enters ${show(p)} twice`);
      seen.add(key(p));
    });
  });

  for (const p of tilesWhere(g, (ch) => ch === ":")) {
    if (!road.has(key(p))) problems.push(`${level.id}: road at ${show(p)} has no lane`);
  }
  for (const p of tilesWhere(g, (ch) => ch === "H")) {
    if (!ends.has(key(p))) problems.push(`${level.id}: gate at ${show(p)} ends no route or lane`);
    if (p.x !== 0 && p.y !== 0 && p.x !== g.width - 1 && p.y !== g.height - 1) {
      problems.push(`${level.id}: gate at ${show(p)} is not on the border`);
    }
  }
  return problems;
}

// ---- spawns and station access ------------------------------------------------------------------

const DIRECTION_STEP: Readonly<Record<Direction, Pos>> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

/** The plank's tiles when it points that way, from the pivot outwards. */
function plankTiles(plank: TurningPlank, direction: Direction): Pos[] {
  const d = DIRECTION_STEP[direction];
  return Array.from({ length: plank.length }, (_, i) => ({
    x: plank.pivot.x + d.x * i,
    y: plank.pivot.y + d.y * i,
  }));
}

/** A spawn is on a floor tile: never on a road, a walker's route or a plank tile. */
export function checkSpawnTiles(level: LevelDef): string[] {
  const g = parseGrid(level, null);
  const road = (carsOf(level)?.lanes ?? []).flatMap((lane) => laneTiles(g, lane));
  const route = (walkersOf(level)?.routes ?? []).flatMap(routeTiles);
  const plank = (planksOf(level)?.planks ?? []).flatMap((p) =>
    p.directions.flatMap((d) => plankTiles(p, d)),
  );
  const problems: string[] = [];
  g.spawns.forEach((s, i) => {
    const name = `${level.id}: spawn ${i + 1}`;
    if (s === null) {
      problems.push(`${name} is missing`);
      return;
    }
    for (const [what, tiles] of [
      ["a road", road],
      ["a walker's route", route],
      ["a plank tile", plank],
    ] as const) {
      if (tiles.some((p) => key(p) === key(s))) problems.push(`${name} ${show(s)} is on ${what}`);
    }
  });
  return problems;
}

/** Every station except a plain counter can be used from a tile that is neither road nor plank. */
export function checkStationAccess(level: LevelDef): string[] {
  const problems: string[] = [];
  for (const n of PLAYER_COUNTS) {
    const g = parseGrid(level, n);
    for (const s of g.stations) {
      if (s.type === "counter" && !s.extinguisher) continue;
      if (neighbours(s).some((p) => isFloor(g.at(p.x, p.y)))) continue;
      problems.push(
        `${level.id} with ${n} players: ${s.symbol}${show(s)} can only be used from a road or a plank`,
      );
    }
  }
  return problems;
}

// ---- walkers and cars ---------------------------------------------------------------------------

/** docs/plans/milestone-12.md, B2: the centres of a route's walkers `time` seconds after play begins. */
function walkersOnRoute(route: WalkerRoute, time: number): Pos[] {
  const s = time - route.offsetSeconds;
  const legs = route.path.slice(1).map((to, i) => {
    const from = route.path[i] ?? to;
    return { from, to, length: Math.abs(to.x - from.x) + Math.abs(to.y - from.y) };
  });
  const total = legs.reduce((sum, l) => sum + l.length, 0);
  const out: Pos[] = [];
  for (let n = 0; n * route.everySeconds <= s + EPSILON; n++) {
    let d = (s - n * route.everySeconds) * route.speed;
    if (d < -EPSILON || d > total + EPSILON) continue;
    for (const { from, to, length } of legs) {
      if (d <= length + EPSILON) {
        out.push({
          x: from.x + 0.5 + Math.sign(to.x - from.x) * d,
          y: from.y + 0.5 + Math.sign(to.y - from.y) * d,
        });
        break;
      }
      d -= length;
    }
  }
  return out;
}

/** B3: the boxes of a lane's cars `time` seconds after play begins, as centre and half sizes. */
function carsOnLane(g: ParsedGrid, lane: CarLane, time: number) {
  const n = lane.axis === "x" ? g.width : g.height;
  const { length, width } = VEHICLES[lane.vehicle];
  const out: { x: number; y: number; halfX: number; halfY: number }[] = [];
  for (let k = 0; lane.offsetSeconds + k * lane.everySeconds <= time + EPSILON; k++) {
    const run = TUNING.carSpeed * (time - lane.offsetSeconds - k * lane.everySeconds);
    const u = lane.direction === 1 ? -2 + run : n + 2 - run;
    if (u < -2 || u > n + 2) continue;
    out.push(
      lane.axis === "x"
        ? { x: u, y: lane.at + 0.5, halfX: length / 2, halfY: width / 2 }
        : { x: lane.at + 0.5, y: u, halfX: width / 2, halfY: length / 2 },
    );
  }
  return out;
}

/**
 * The whole match, tick by tick: two walkers are never closer than 0.7 tiles (centres), and a walker is
 * never closer than 0.5 tiles to a car's box. Reports the first breach of each kind.
 */
export function checkTraffic(level: LevelDef): string[] {
  const routes = walkersOf(level)?.routes ?? [];
  if (routes.length === 0) return [];
  const g = parseGrid(level, null);
  const lanes = carsOf(level)?.lanes ?? [];
  let crowded = null as string | null;
  let hit = null as string | null;
  const at = (tick: number): string => `${(tick / TICKS_PER_SECOND).toFixed(2)} s`;
  for (let tick = 0; tick <= level.durationSeconds * TICKS_PER_SECOND; tick++) {
    const time = tick / TICKS_PER_SECOND;
    const walkers = routes.flatMap((r) => walkersOnRoute(r, time));
    const cars = lanes.flatMap((l) => carsOnLane(g, l, time));
    walkers.forEach((a, i) => {
      for (const b of walkers.slice(i + 1)) {
        const gap = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
        if (gap < MIN_WALKER_SPACING - EPSILON) {
          crowded ??= `${level.id}: two walkers are ${gap.toFixed(2)} tiles apart at ${at(tick)}`;
        }
      }
      for (const car of cars) {
        const dx = Math.max(Math.abs(a.x - car.x) - car.halfX, 0);
        const dy = Math.max(Math.abs(a.y - car.y) - car.halfY, 0);
        const gap = Math.sqrt(dx * dx + dy * dy);
        if (gap < MIN_WALKER_CAR_GAP - EPSILON) {
          hit ??= `${level.id}: a walker is ${gap.toFixed(2)} tiles from a car at ${at(tick)}`;
        }
      }
    });
  }
  return [crowded, hit].filter((p): p is string => p !== null);
}

// ---- turning planks -----------------------------------------------------------------------------

/** B4: a direction joins when all its tiles are "+" and the tile past its end is a basket floor. */
function joins(g: ParsedGrid, plank: TurningPlank, direction: Direction): boolean {
  const d = DIRECTION_STEP[direction];
  const end = { x: plank.pivot.x + d.x * plank.length, y: plank.pivot.y + d.y * plank.length };
  return (
    isFloor(g.at(end.x, end.y)) && plankTiles(plank, direction).every((p) => g.at(p.x, p.y) === "+")
  );
}

/** The tiles the plank passes over while it turns from one direction to the next. */
function sweptTiles(plank: TurningPlank): Pos[] {
  const reach = (plank.length - 0.8) * (plank.length - 0.8);
  return plank.directions.flatMap((from, i) => {
    const a = DIRECTION_STEP[from];
    const b = DIRECTION_STEP[plank.directions[(i + 1) % plank.directions.length] ?? from];
    const out: Pos[] = [];
    for (let u = 0; u < plank.length; u++) {
      for (let v = 0; v < plank.length; v++) {
        if (u * u + v * v > reach) continue;
        out.push({
          x: plank.pivot.x + a.x * u + b.x * v,
          y: plank.pivot.y + a.y * u + b.y * v,
        });
      }
    }
    return out;
  });
}

/** The longest time a plank joins nothing, from the end of one join to the start of the next. */
function longestWait(joining: readonly boolean[], restSeconds: number): number {
  const count = joining.length;
  const at = joining.flatMap((j, i) => (j ? [i] : []));
  const steps = at.map((i, k) => ((at[(k + 1) % at.length] ?? i) - i + count - 1) % count);
  // `steps` is one less than the directions from one join to the next.
  return Math.max(
    ...steps.map((s) => (s + 1) * (restSeconds + TUNING.plankTurnSeconds) - restSeconds),
  );
}

/**
 * "+" tiles are exactly the tiles of all joining directions. Every plank joins at least once and never
 * waits longer than 20 s; its pivot is next to a basket floor tile; it points and sweeps over sky only;
 * no tile belongs to two planks. With the joining directions as floor all baskets are connected, and
 * without them they are 2 or 3 separate baskets.
 */
export function checkPlanks(level: LevelDef): string[] {
  const def = planksOf(level);
  const g = parseGrid(level, null);
  const plus = tilesWhere(g, (ch) => ch === "+");
  if (def === undefined) {
    return plus.map((p) => `${level.id}: "+" at ${show(p)} without turning planks`);
  }
  const problems: string[] = [];
  const covered = new Set<string>();
  const owner = new Map<string, number>();
  def.planks.forEach((plank, i) => {
    const name = `${level.id}: plank ${i + 1}`;
    const joining = plank.directions.map((d) => joins(g, plank, d));
    plank.directions.forEach((d, k) => {
      if (joining[k]) for (const p of plankTiles(plank, d)) covered.add(key(p));
    });
    if (!joining.includes(true)) {
      problems.push(`${name} joins in no direction`);
    } else {
      const wait = longestWait(joining, def.restSeconds);
      if (wait > MAX_JOIN_WAIT_SECONDS) {
        problems.push(`${name} waits ${wait.toFixed(1)} s between two joins`);
      }
    }
    if (!neighbours(plank.pivot).some((p) => isFloor(g.at(p.x, p.y)))) {
      problems.push(`${name} has no basket floor beside its pivot`);
    }
    const pointed = plank.directions.flatMap((d) => plankTiles(plank, d));
    const mine = new Map([...pointed, ...sweptTiles(plank)].map((p) => [key(p), p]));
    for (const [k, p] of mine) {
      if (!isSky(g.at(p.x, p.y))) {
        problems.push(`${name} points or sweeps over "${g.at(p.x, p.y)}" at ${show(p)}`);
      }
      const other = owner.get(k);
      if (other !== undefined) {
        problems.push(`${name} shares ${show(p)} with plank ${other}`);
      }
      owner.set(k, i + 1);
    }
  });
  for (const p of plus) {
    if (!covered.has(key(p))) {
      problems.push(`${level.id}: "+" at ${show(p)} belongs to no joining direction`);
    }
  }
  const joined = components(tilesWhere(g, (ch) => isFloor(ch) || ch === "+"));
  if (joined.length !== 1) {
    problems.push(`${level.id}: ${joined.length} separate parts even with every plank joined`);
  }
  const baskets = components(tilesWhere(g, isFloor));
  if (baskets.length < 2 || baskets.length > 3) {
    problems.push(`${level.id}: ${baskets.length} baskets without the planks, needs 2 or 3`);
  }
  return problems;
}

// ---- eruptions ----------------------------------------------------------------------------------

/** B5: floor tiles an ember may hit: no spawn and no tile beside the extinguisher's counter. */
export function emberCandidates(g: ParsedGrid): Pos[] {
  const extinguishers = g.stations.filter((s) => s.extinguisher);
  const spared = new Set(extinguishers.flatMap(neighbours).map(key));
  return tilesWhere(g, (ch) => ch === ".").filter((p) => !spared.has(key(p)));
}

/**
 * No road, gangplank or plank. With any one candidate tile taken away the other floor tiles stay
 * connected. There are at least 4 times as many candidates as the most embers.
 */
export function checkEruption(level: LevelDef): string[] {
  const def = eruptionOf(level);
  if (def === undefined) return [];
  const g = parseGrid(level, null);
  const problems: string[] = [];
  for (const p of tilesWhere(g, (ch) => ch === ":" || ch === "=" || ch === "+")) {
    problems.push(`${level.id}: an eruption level with "${g.at(p.x, p.y)}" at ${show(p)}`);
  }
  const floor = tilesWhere(g, isFloor);
  const candidates = emberCandidates(g);
  for (const burning of candidates) {
    const rest = floor.filter((p) => key(p) !== key(burning));
    if (components(rest).length > 1) {
      problems.push(`${level.id}: a fire at ${show(burning)} cuts the floor in two`);
    }
  }
  const most = Math.max(...def.embers);
  if (candidates.length < CANDIDATES_PER_EMBER * most) {
    problems.push(`${level.id}: ${candidates.length} candidate tiles for ${most} embers`);
  }
  return problems;
}

/** All the checks of this file. */
export function checkNewMechanics(level: LevelDef): string[] {
  return [
    checkRoadsAndGates,
    checkSpawnTiles,
    checkStationAccess,
    checkTraffic,
    checkPlanks,
    checkEruption,
  ].flatMap((check) => check(level));
}
