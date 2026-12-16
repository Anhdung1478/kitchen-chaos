// The match fuzz harness: random chefs play through queueInput + tickMatch only (via the driver),
// and every invariant is checked after every tick. All its randomness comes from its own seeded
// generator, never from the match's rng, so a run replays exactly from its options. Never imported
// by non-test source.
import type { ItemKind, LevelDef, StationType } from "@kc/game-content";
import type { InputMsg } from "@kc/shared";
import { checkInvariants, heldItem, stationItem } from "../items";
import type { StationInstance } from "../level";
import { removePlayer, setPlayerConnected, type MatchState, type Slot } from "../match";
import { createRng, type Rng } from "../rng";
import { stateDigest, stateHash } from "./digest";
import { accessTile, createDriver, createNavigator } from "./driver";
import { newMatch } from "./match";

export interface FuzzOptions {
  level: LevelDef;
  slots: Slot[];
  seed: number;
  ticks: number;
  removeAtTick?: number;
  /** Also record stateHash after every tick in FuzzResult.hashes (for the determinism guard). */
  traceHashes?: boolean;
}

export interface FuzzResult {
  digest: string;
  eventLog: string;
  violations: string[];
  eventCounts: Record<string, number>;
  /** stateHash after each fuzz tick when traceHashes is set, else empty. */
  hashes: number[];
  /** null, or how to replay the first failure: options, tick and the inputs fed for that tick. */
  replay: string | null;
  /** Inputs the fuzz fed that queueInput refused (they never reached a rule). */
  refusedInputs: number;
}

type StepInput = Partial<Omit<InputMsg, "seq">>;

/** A plan gives one input per call, or null when it is over. */
type Plan = () => StepInput | null;

/** XOR mask that separates the input generator's seed from the match seed (brief). */
const INPUT_SEED_MASK = 0x5bd1e995;
const VISIT_CHANCE = 0.7;
/**
 * Tuned (the brief allows it): a visit goes back to the slot's previous station this often instead of
 * a random one, so E-then-Space on one board (a chop) and repeated work happen in a 4000-tick run.
 */
const REVISIT_CHANCE = 0.5;
/**
 * Tuned: this often a visit picks among the stations where E can do something: with empty hands, those
 * with something to take (a crate, an item on top, a stack or return with dishes); with full hands,
 * those of the types that can take what it holds. Else any station. Without it a raw ingredient
 * almost never reached a board or a stove in a 4000-tick run.
 */
const FOCUS_CHANCE = 0.85;
const FOCUS_TYPES: Readonly<Record<ItemKind, readonly StationType[]>> = {
  ingredient: ["board", "stove", "grill", "trash"],
  container: ["counter", "stove", "serving-window"],
  cookware: ["counter", "stove", "trash"],
  extinguisher: ["stove", "grill", "counter"],
  "dirty-stack": ["sink"],
};
/** A visit's action after facing the station: cumulative chances of E, Space, Q (else nothing). */
const VISIT_ACTIONS = { e: 0.6, space: 0.85, q: 0.95 } as const;
/**
 * Tuned: the same with empty hands at a board holding an ingredient or a sink with dirty dishes, where
 * Space does work. With the brief's split a chop was too rare to count on in a 4000-tick run.
 */
const WORK_ACTIONS = { e: 0.2, space: 0.9, q: 0.95 } as const;
const SPACE_MIN_TICKS = 20;
const SPACE_MAX_TICKS = 150;
/** A visit that has not arrived after this many ticks (a chef in the way) gives up. */
const VISIT_WALK_LIMIT = 300;
const WANDER_MIN_TICKS = 10;
const WANDER_MAX_TICKS = 40;
const WANDER_E = 0.05;
const WANDER_Q = 0.01;
const WANDER_DASH = 0.02;
const WANDER_SPACE = 0.3;
const TOGGLE_CHANCE = 0.0005;
const MAX_VIOLATIONS = 20;
/** The facing input towards the station before acting, as the driver's walkToStation. */
const FACE_NUDGE = 0.05;
const DIAGONAL = Math.sqrt(0.5);
/** Eight directions and standing still. */
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [DIAGONAL, DIAGONAL],
  [0, 1],
  [-DIAGONAL, DIAGONAL],
  [-1, 0],
  [-DIAGONAL, -DIAGONAL],
  [0, -1],
  [DIAGONAL, -DIAGONAL],
  [0, 0],
];

function between(rng: Rng, lo: number, hi: number): number {
  return lo + rng.int(hi - lo + 1);
}

/** Whether Space with empty hands does work at the station: a board with an item, a sink with dishes. */
function hasWork(state: MatchState, s: StationInstance): boolean {
  if (s.type === "board") return stationItem(state, s.id) !== null;
  return s.type === "sink" && s.dirtyPlates + s.dirtyBowls > 0;
}

/** Whether E with empty hands can take something at the station. */
function hasSomethingToTake(state: MatchState, s: StationInstance): boolean {
  if (s.type === "crate" || stationItem(state, s.id) !== null) return true;
  if (s.type === "plate-stack" || s.type === "bowl-stack") return s.clean > 0;
  return s.type === "dirty-return" && s.dirtyPlates + s.dirtyBowls > 0;
}

/** Walk to a random station's access tile, face it, then E, hold Space, Q or nothing. */
function visitPlan(state: MatchState, slot: Slot, rng: Rng, visited: Map<Slot, number>): Plan {
  const stations = state.level.stations;
  const previous = visited.get(slot);
  const held = heldItem(state, slot);
  let station: StationInstance | undefined;
  if (previous !== undefined && rng.next() < REVISIT_CHANCE) station = stations[previous - 1];
  else if (rng.next() < FOCUS_CHANCE) {
    const fits = stations.filter((s) =>
      held === null ? hasSomethingToTake(state, s) : FOCUS_TYPES[held.kind].includes(s.type),
    );
    station = fits.length > 0 ? fits[rng.int(fits.length)] : stations[rng.int(stations.length)];
  } else station = stations[rng.int(stations.length)];
  if (station === undefined) return () => null;
  visited.set(slot, station.id);
  const tile = accessTile(state, slot, station.id);
  if (tile === null) return () => null;
  const nav = createNavigator(state, slot, tile.x, tile.y);
  const body = state.players.find((p) => p.slot === slot)?.body;
  let walked = 0;
  let phase: "walk" | "face" | "act" = "walk";
  let action: StepInput | null = null;
  let left = 0;
  return () => {
    if (phase === "walk") {
      const move = nav.next();
      if (move === "blocked" || walked >= VISIT_WALK_LIMIT) return null;
      walked += 1;
      if (move !== "arrived") return move;
      phase = "face";
    }
    if (phase === "face") {
      phase = "act";
      if (body === undefined) return null;
      const work = heldItem(state, slot) === null && hasWork(state, station);
      const split = work ? WORK_ACTIONS : VISIT_ACTIONS;
      const r = rng.next();
      if (r < split.e) [action, left] = [{ interact: true }, 1];
      else if (r < split.space) {
        [action, left] = [{ prep: true }, between(rng, SPACE_MIN_TICKS, SPACE_MAX_TICKS)];
      } else if (r < split.q) [action, left] = [{ throw: true }, 1];
      const dx = station.x + 0.5 - body.x;
      const dy = station.y + 0.5 - body.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      return d === 0 ? {} : { mx: (dx / d) * FACE_NUDGE, my: (dy / d) * FACE_NUDGE };
    }
    if (action === null || left <= 0) return null;
    left -= 1;
    return action;
  };
}

/** 10–40 ticks in one of 8 directions or standing; E, Q and dash at random; Space held or not throughout. */
function wanderPlan(rng: Rng): Plan {
  let left = between(rng, WANDER_MIN_TICKS, WANDER_MAX_TICKS);
  const [mx, my] = DIRECTIONS[rng.int(DIRECTIONS.length)] ?? [0, 0];
  const prep = rng.next() < WANDER_SPACE;
  return () => {
    if (left <= 0) return null;
    left -= 1;
    const input: StepInput = { mx, my, prep };
    if (rng.next() < WANDER_E) input.interact = true;
    if (rng.next() < WANDER_Q) input.throw = true;
    if (rng.next() < WANDER_DASH) input.dash = true;
    return input;
  };
}

function drawPlan(state: MatchState, slot: Slot, rng: Rng, visited: Map<Slot, number>): Plan {
  return rng.next() < VISIT_CHANCE ? visitPlan(state, slot, rng, visited) : wanderPlan(rng);
}

/** Runs a fuzz match (see the brief of Task 20): ticks of play after the countdown, inputs only. */
export function runFuzz(o: FuzzOptions): FuzzResult {
  const state = newMatch({ level: o.level, slots: o.slots, seed: o.seed });
  const rng = createRng((o.seed ^ INPUT_SEED_MASK) >>> 0);
  const d = createDriver(state, { checkInvariants: false });
  d.until((s) => s.phase === "playing", state.startsAtTick);

  const plans = new Map<Slot, Plan>();
  /** The station id of each slot's latest visit. */
  const visited = new Map<Slot, number>();
  const violations: string[] = [];
  const hashes: number[] = [];
  let replay: string | null = null;
  let inputs: Partial<Record<Slot, StepInput>> = {};

  const fail = (i: number, messages: string[]): void => {
    for (const m of messages) {
      if (violations.length < MAX_VIOLATIONS) violations.push(`tick ${state.tick}: ${m}`);
    }
    replay ??=
      `runFuzz({ level: "${o.level.id}", slots: [${o.slots.join(", ")}], seed: ${o.seed}, ` +
      `ticks: ${o.ticks}, removeAtTick: ${o.removeAtTick ?? "none"} }): first failure at tick ` +
      `${state.tick} (fuzz tick ${i}); inputs fed for it: ${JSON.stringify(inputs)}`;
  };

  for (let i = 0; i < o.ticks && state.phase === "playing"; i++) {
    if (rng.next() < TOGGLE_CHANCE) {
      const present = state.players.filter((p) => p.present);
      const p = present[rng.int(present.length)];
      if (p !== undefined) {
        setPlayerConnected(state, p.slot, !p.connected);
        plans.delete(p.slot);
      }
    }
    if (i === o.removeAtTick) {
      const last = state.players.filter((p) => p.present).at(-1);
      if (last !== undefined) {
        removePlayer(state, last.slot);
        plans.delete(last.slot);
      }
    }

    inputs = {};
    for (const p of state.players) {
      if (!p.present || !p.connected) continue;
      let input: StepInput | null = null;
      for (let tries = 0; input === null && tries < 4; tries++) {
        let plan = plans.get(p.slot);
        if (plan === undefined || tries > 0) {
          plan = drawPlan(state, p.slot, rng, visited);
          plans.set(p.slot, plan);
        }
        input = plan();
      }
      inputs[p.slot] = input ?? {};
    }

    try {
      d.step(inputs);
    } catch (err) {
      fail(i, [`threw ${err instanceof Error ? err.message : String(err)}`]);
      break;
    }
    const broken = checkInvariants(state);
    if (broken.length > 0) fail(i, broken);
    if (o.traceHashes === true) hashes.push(stateHash(state));
  }

  const eventCounts: Record<string, number> = {};
  for (const e of d.events) eventCounts[e.e] = (eventCounts[e.e] ?? 0) + 1;
  return {
    digest: stateDigest(state),
    eventLog: JSON.stringify(d.events),
    violations,
    eventCounts,
    hashes,
    replay,
    refusedInputs: d.refused.length,
  };
}
