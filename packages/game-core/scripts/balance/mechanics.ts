// What the mechanics of a kitchen cost: the wait at each crossing (gangplank, road, turning plank)
// and the chef-seconds that walkers, cars and eruptions take from a match. Everything is read from
// the level (milestone-12.md §B8).
import type { CarLane, EruptionDef, LevelDef } from "@kc/game-content";
import type { PlayerCount } from "@kc/shared";
import { tuning } from "../../src/content";
import type { LevelRuntime } from "../../src/level";

/** The assumptions about the mechanics; part of MODEL, so they are in the report. */
export const MECHANIC_COSTS = {
  /** Walkers: this share of every chef's time is lost in their way. */
  walkerShare: 0.02,
  /** Seconds a chef looks before they cross one lane. */
  laneLookSeconds: 0.3,
  /** A lane is closed for this long around each car. */
  laneClosedSeconds: 1.2,
  /** Share of the cars that hit a chef. */
  knockoutsPerCar: 0.1,
  /** Seconds one knock-out costs: 2 s out and the way back. */
  knockoutCostSeconds: 5,
  /** Seconds of one chef's time each eruption costs, whatever its size. */
  eruptionSeconds: 4,
  /** And for each of its embers. */
  emberSeconds: 1.2,
} as const;

/** An eruption is left out when the match ends sooner after its start (milestone-12.md §B5). */
const ERUPTION_ROOM_SECONDS = 10;

/** Tiles a chef can walk on but has to wait for: a gangplank, one lane, or one direction of a plank. */
export interface Crossing {
  kind: "gangplank" | "lane" | "plank";
  /** Row-major tile indices. */
  tiles: ReadonlySet<number>;
  /** Expected seconds a chef waits before they step on it. */
  wait: number;
}

/** Expected wait of a chef who arrives at a random moment of a cycle with these closed times. */
export function closedWait(closed: readonly number[], cycle: number): number {
  return closed.reduce((sum, g) => sum + g * g, 0) / (2 * cycle);
}

function laneCrossing(level: LevelRuntime, lane: CarLane): Crossing {
  const tiles = new Set<number>();
  for (const [i, tile] of level.tiles.entries()) {
    const across = lane.axis === "x" ? Math.floor(i / level.width) : i % level.width;
    if (tile === "road" && across === lane.at) tiles.add(i);
  }
  const { laneLookSeconds, laneClosedSeconds } = MECHANIC_COSTS;
  const wait = laneLookSeconds + closedWait([laneClosedSeconds], lane.everySeconds);
  return { kind: "lane", tiles, wait };
}

/**
 * One crossing for each direction in which a plank joins two baskets, closed whenever the plank turns
 * or rests elsewhere. A chef waits at the plank on their way: that another one may join the same
 * baskets sooner is not counted.
 */
function plankCrossings(level: LevelRuntime, restSeconds: number): Crossing[] {
  const step = restSeconds + tuning().plankTurnSeconds;
  return level.planks.flatMap(({ def, joins }) =>
    [...new Set(def.directions)].flatMap((direction): Crossing[] => {
      const tiles = joins[def.directions.indexOf(direction)] ?? null;
      if (tiles === null) return [];
      const count = def.directions.length;
      const open = def.directions.flatMap((d, i) => (d === direction ? [i] : []));
      const closed = open.map((at, k) => {
        const next = open[k + 1] ?? (open[0] ?? 0) + count;
        return (next - at) * step - restSeconds;
      });
      return [
        {
          kind: "plank",
          tiles: new Set(tiles.map((t) => t.y * level.width + t.x)),
          wait: closedWait(closed, count * step),
        },
      ];
    }),
  );
}

/** Every crossing of the level. */
export function crossingsOf(level: LevelRuntime): Crossing[] {
  return level.def.environment.flatMap((m): Crossing[] => {
    switch (m.id) {
      case "gangplank": {
        const { extendedSeconds, retractedSeconds } = m;
        const tiles = new Set(
          level.dynamicTiles
            .filter((t) => t.mechanic === "gangplank")
            .map((t) => t.pos.y * level.width + t.pos.x),
        );
        const wait = closedWait([retractedSeconds], extendedSeconds + retractedSeconds);
        return [{ kind: "gangplank", tiles, wait }];
      }
      case "cars":
        return m.lanes.map((lane) => laneCrossing(level, lane));
      case "turning-planks":
        return plankCrossings(level, m.restSeconds);
      case "walkers":
      case "eruption":
        return [];
    }
  });
}

/** Cars of one lane that start before the match ends. */
function carsInMatch(lane: CarLane, durationSeconds: number): number {
  return Math.max(0, Math.ceil((durationSeconds - lane.offsetSeconds) / lane.everySeconds));
}

function eruptionsInMatch(def: EruptionDef, durationSeconds: number): number {
  const room = durationSeconds - ERUPTION_ROOM_SECONDS - def.firstSeconds;
  return room < 0 ? 0 : Math.floor(room / def.everySeconds) + 1;
}

/** Chef-seconds that the walkers, cars and eruptions of a level take from a whole match. */
export function mechanicLoss(def: LevelDef, players: PlayerCount): number {
  const c = MECHANIC_COSTS;
  let loss = 0;
  for (const m of def.environment) {
    if (m.id === "walkers") {
      loss += c.walkerShare * players * def.durationSeconds;
    } else if (m.id === "cars") {
      for (const lane of m.lanes) {
        loss += carsInMatch(lane, def.durationSeconds) * c.knockoutsPerCar * c.knockoutCostSeconds;
      }
    } else if (m.id === "eruption") {
      const embers = m.embers[players - 1] ?? 0;
      loss +=
        eruptionsInMatch(m, def.durationSeconds) * (c.eruptionSeconds + c.emberSeconds * embers);
    }
  }
  return loss;
}
