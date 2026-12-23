// What a careful chef knows of the near future (milestone-12.md §B10, 12.13): where cars and walkers
// will be and when a plank rests, all of which follow from the clock, the floor fires, and the embers
// whose shadow a player sees. Nothing here looks at the match's random numbers. Times are ticks of the
// match. Test support for the scripted chef. Never imported by non-test source.
import { ticks, tuning, VEHICLES } from "../content";
import { carsAt, ENV_MECHANICS, walkersAt, type Ember } from "../environment";
import type { LevelRuntime } from "../level";
import type { MatchState } from "../match";

/** The forecast looks at this many ticks at once. */
export const SLICE = 5;
/** A road must stay free this long after the crossing, and a plank must rest this long after it. */
export const ROAD_MARGIN_SECONDS = 0.5;
export const PLANK_MARGIN_SECONDS = 0.3;
/** A chef keeps this far away from a walker, in tiles, on top of the distance at which it pushes. */
const WALKER_SLACK = 0.1;

/** The ticks a chef needs to walk that many tiles from rest. */
export function walkTicks(tiles: number): number {
  const { walkSpeed, acceleration } = tuning();
  return Math.ceil(ticks(1) * (tiles / walkSpeed + walkSpeed / acceleration / 2));
}

/** The ticks from one join of a plank to the end of the longest time without one, and the way over it. */
function plankWait(level: LevelRuntime, restSeconds: number): number {
  const rest = ticks(restSeconds);
  const step = rest + ticks(tuning().plankTurnSeconds);
  let longest = 0;
  for (const plank of level.planks) {
    const count = plank.joins.length;
    const need = walkTicks(plank.def.length + 1) + ticks(PLANK_MARGIN_SECONDS);
    plank.joins.forEach((tiles, i) => {
      if (tiles === null) return;
      let next = 1;
      while (next < count && plank.joins[(i + next) % count] === null) next += 1;
      longest = Math.max(longest, next * step - rest + need);
    });
  }
  return longest;
}

/**
 * The longest a chef may have to wait, in ticks, until a way opens that a mechanic of the level has
 * closed: a retracted gangplank, a plank that points elsewhere (or too late to get over), the cars and
 * walkers that pass one after the other, and a floor fire that burns out alone. The mechanics are added
 * up, as if each closed the way when the one before opened it.
 */
export function longestWait(level: LevelRuntime): number {
  const t = tuning();
  let wait = 0;
  for (const m of level.def.environment) {
    if (m.id === "gangplank") wait += ticks(m.retractedSeconds);
    if (m.id === "turning-planks") wait += plankWait(level, m.restSeconds);
    if (m.id === "eruption") wait += ticks(t.floorFireSeconds);
    if (m.id === "cars") {
      const over = walkTicks(m.lanes.length + 1) + ticks(ROAD_MARGIN_SECONDS);
      for (const lane of m.lanes) {
        const reach = VEHICLES[lane.vehicle].length + 2 * t.carHitMargin + 1;
        wait += ticks(reach / t.carSpeed) + over;
      }
    }
    if (m.id === "walkers") {
      const reach = 2 * (t.chefRadius + t.walkerRadius + WALKER_SLACK);
      for (const r of m.routes) wait += ticks(reach / r.speed) + walkTicks(2);
    }
  }
  return wait;
}

/**
 * The embers whose shadow a player can see. The state holds all embers of an eruption from its start,
 * but each shows only for the time of its fall.
 */
export function embersInSight(state: MatchState): Ember[] {
  const env = state.env.find((e) => e.id === "eruption");
  if (env?.id !== "eruption") return [];
  return env.embers.filter((e) => e.landTick - state.tick <= ticks(tuning().emberFallSeconds));
}

export interface Forecast {
  /** Whether a car's hit box reaches into tile (x, y) at some moment from tick `from` to tick `to`. */
  carNear(x: number, y: number, from: number, to: number): boolean;
  /** Whether a walker comes so near that it would push a chef at the centre of tile (x, y). */
  walkerNear(x: number, y: number, from: number, to: number): boolean;
  /** Whether the plank tile (x, y) can be walked on in every tick from `from` to `to`. */
  plankRests(x: number, y: number, from: number, to: number): boolean;
  /** The tick from which tile (x, y) cannot be walked on because it burns: 0 when it burns now, Infinity without a fire or an ember. */
  burnsFrom(x: number, y: number): number;
}

type Marks = Uint8Array;

function build(state: MatchState): Forecast {
  const { level } = state;
  const { width, height } = level;
  const t = tuning();
  const carsEnv = state.env.find((e) => e.id === "cars");
  const walkersEnv = state.env.find((e) => e.id === "walkers");
  const planksEnv = state.env.find((e) => e.id === "turning-planks");
  const eruptionEnv = state.env.find((e) => e.id === "eruption");

  const markBox = (marks: Marks, x: number, y: number, halfX: number, halfY: number): void => {
    for (let ty = Math.max(0, Math.floor(y - halfY)); ty < Math.min(height, y + halfY); ty++) {
      for (let tx = Math.max(0, Math.floor(x - halfX)); tx < Math.min(width, x + halfX); tx++) {
        marks[ty * width + tx] = 1;
      }
    }
  };

  const markCars = (marks: Marks, tick: number): void => {
    if (carsEnv?.id !== "cars") return;
    for (const car of carsAt(level, carsEnv.def, tick - carsEnv.sinceTick)) {
      const box = VEHICLES[car.vehicle];
      const alongX = carsEnv.def.lanes[car.lane]?.axis === "x";
      const halfX = (alongX ? box.length : box.width) / 2 + t.carHitMargin;
      const halfY = (alongX ? box.width : box.length) / 2 + t.carHitMargin;
      markBox(marks, car.x, car.y, halfX, halfY);
    }
  };

  const reach = t.chefRadius + t.walkerRadius + WALKER_SLACK;
  const markWalkers = (marks: Marks, tick: number): void => {
    if (walkersEnv?.id !== "walkers") return;
    for (const w of walkersAt(level, walkersEnv.def, tick - walkersEnv.sinceTick)) {
      for (let ty = Math.floor(w.y - 1); ty <= Math.floor(w.y + 1); ty++) {
        for (let tx = Math.floor(w.x - 1); tx <= Math.floor(w.x + 1); tx++) {
          if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
          const dx = tx + 0.5 - w.x;
          const dy = ty + 0.5 - w.y;
          if (dx * dx + dy * dy < reach * reach) marks[ty * width + tx] = 1;
        }
      }
    }
  };

  /** The tiles marked in some tick of a slice; worked out once per slice. */
  const inSlices = (mark: (marks: Marks, tick: number) => void) => {
    const slices = new Map<number, Marks>();
    const marksOf = (slice: number): Marks => {
      let marks = slices.get(slice);
      if (marks === undefined) {
        marks = new Uint8Array(width * height);
        for (let i = 0; i < SLICE; i++) mark(marks, slice * SLICE + i);
        slices.set(slice, marks);
      }
      return marks;
    };
    return (x: number, y: number, from: number, to: number): boolean => {
      for (let s = Math.floor(from / SLICE); s * SLICE <= to; s++) {
        if (marksOf(s)[y * width + x] === 1) return true;
      }
      return false;
    };
  };
  const never = (): boolean => false;

  const plankRests = (x: number, y: number, from: number, to: number): boolean => {
    if (planksEnv?.id !== "turning-planks") return false;
    const { isWalkableAt } = ENV_MECHANICS["turning-planks"];
    // Looked at so often that no turn fits between two looks.
    for (let tick = from; tick < to; tick += ticks(t.plankTurnSeconds)) {
      if (!isWalkableAt(planksEnv, x, y, tick)) return false;
    }
    return isWalkableAt(planksEnv, x, y, to);
  };

  return {
    carNear: carsEnv === undefined ? never : inSlices(markCars),
    walkerNear: walkersEnv === undefined ? never : inSlices(markWalkers),
    plankRests,
    burnsFrom: (x, y) => {
      if (eruptionEnv?.id !== "eruption") return Infinity;
      if (eruptionEnv.fires.some((f) => f.x === x && f.y === y)) return 0;
      return embersInSight(state).find((e) => e.x === x && e.y === y)?.landTick ?? Infinity;
    },
  };
}

const forecasts = new WeakMap<MatchState, Forecast>();

/** The forecast of this match (one per match: it remembers what it worked out). */
export function forecastOf(state: MatchState): Forecast {
  let f = forecasts.get(state);
  if (f === undefined) {
    f = build(state);
    forecasts.set(state, f);
  }
  return f;
}
