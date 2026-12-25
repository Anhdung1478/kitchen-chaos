// The match fuzz harness: chefs, random or guided (guided.ts), play through queueInput + tickMatch
// only (via the driver), and every invariant is checked after every tick, and that nothing lies on the
// floor. All its randomness comes
// from its own seeded generator, never from the match's rng, so a run replays exactly from its
// options. Never imported by non-test source.
import type { LevelDef } from "@kc/game-content";
import { tuning } from "../content";
import { walkersAt } from "../environment";
import { advanceFlight } from "../interaction";
import { checkInvariants, itemsOnFloor } from "../items";
import { isWalkableTile, stackKind, type TilePos } from "../level";
import {
  removePlayer,
  setPlayerConnected,
  type MatchState,
  type PendingRespawn,
  type Slot,
} from "../match";
import { createRng } from "../rng";
import { rngDraws, stateDigest, stateHash } from "./digest";
import { createDriver } from "./driver";
import { rolePlan, type Role } from "./guided";
import { newMatch } from "./match";
import { between, type Plan, type PlanCtx, type StepInput } from "./plans";

export type { Role } from "./guided";

export interface FuzzOptions {
  level: LevelDef;
  slots: Slot[];
  seed: number;
  ticks: number;
  removeAtTick?: number;
  /** The role of the chef in slots[i]; missing entries are "random". */
  roles?: Role[];
  /** Also record stateHash after every tick in FuzzResult.hashes (for the determinism guard). */
  traceHashes?: boolean;
  /** Something that happens to the match before a tick besides the inputs, such as a fire; it must be deterministic. */
  before?: (state: MatchState) => void;
  /** Extra checks after every tick, reported like invariant violations (tests of the harness). */
  check?: (state: MatchState) => string[];
}

/** What a run did, beyond the event counts (Milestone 5: throwing, fire spread, the environment). */
export interface FuzzTotals {
  throws: number;
  catches: number;
  /** Every ignition: by heat or by a spread. */
  fireStarts: number;
  /** Ignitions by a spread: each draws the match rng exactly once; only orders and embers also draw (§5.6). */
  fireSpreads: number;
  fireOuts: number;
  /** Throws nothing took that went to a free counter. */
  missesOnCounters: number;
  /** Throws nothing took while no counter in the kitchen was free: the item is lost (O-21). */
  lostToWater: number;
  /** Items taken out of the hands of a player who had been away for 3 s, or who left. */
  absentPutDowns: number;
  /** Dishes taken from a dish rack, and those takes that emptied it. */
  rackTakes: number;
  rackEmptied: number;
  /** Clean dishes that a chef put onto a dish rack. */
  rackReturns: number;
  /** Times food went onto the last dish of a stack, which then stood on the stack station with it. */
  lastDishes: number;
  /** Clean dishes put back on their stack. */
  dishesBack: number;
  /** Pending respawns that were scheduled, and those that came back. */
  respawnsScheduled: number;
  respawns: number;
  /** A chef who stepped onto a dynamic tile from one side and off it onto the other. */
  crossings: number;
  /** Chefs hit by a car. */
  knockOuts: number;
  /** Embers that landed on the tile a chef stood on. */
  embersOnChefs: number;
  /** Burning floor tiles put out with the extinguisher. */
  sprayedTiles: number;
  /**
   * Ticks a chef ended at or inside the reach of a walker, summed over the chefs: one tick each in which
   * a walker pushed the chef or would not let it through.
   */
  walkerPushes: number;
  /** Ticks a chef steered at a dynamic tile beside it that was closed, and stayed off it, summed over the chefs. */
  closedPlanks: number;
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
  /** Dirty plates and bowls that arrived on a dirty return (no event announces them). */
  dirtyReturns: number;
  totals: FuzzTotals;
}

/** XOR mask that separates the input generator's seed from the match seed (brief). */
const INPUT_SEED_MASK = 0x5bd1e995;
const TOGGLE_CHANCE = 0.0005;
/**
 * A guided chef the toggle disconnects comes back after this many ticks (a dropped connection, not a
 * player gone for good): a stall of thousands of ticks would leave the plate cycle unexercised.
 */
const RECONNECT_MIN_TICKS = 60;
const RECONNECT_MAX_TICKS = 600;
const MAX_VIOLATIONS = 20;
/** A chef whose new plans all end at once this many times in a row stands still for the tick. */
const PLAN_TRIES = 4;

function isDynamicTile(state: MatchState, x: number, y: number): boolean {
  return state.level.dynamicTiles.some((d) => d.pos.x === x && d.pos.y === y);
}

/** The items in the air now, with the tile each reaches in the next tick if nothing catches it. */
function flights(state: MatchState): Map<number, TilePos> {
  const out = new Map<number, TilePos>();
  for (const { id, loc } of state.items.values()) {
    if (loc.kind !== "flying") continue;
    const next = advanceFlight(loc);
    out.set(id, { x: Math.floor(next.x), y: Math.floor(next.y) });
  }
  return out;
}

/** Slots of players who are not connected and hold something. */
function absentHolders(state: MatchState): Slot[] {
  return state.players.filter((p) => !p.connected && p.heldItemId !== null).map((p) => p.slot);
}

/** Embers that land in the next tick on a tile on which a chef stands now. */
function embersOverChefs(state: MatchState): number {
  const env = state.env.find((e) => e.id === "eruption");
  if (env?.id !== "eruption") return 0;
  const landing = env.embers.filter((e) => e.landTick === state.tick + 1);
  const standsOn = (e: TilePos): boolean =>
    state.players.some(
      (p) => p.present && Math.floor(p.body.x) === e.x && Math.floor(p.body.y) === e.y,
    );
  return landing.filter(standsOn).length;
}

/** Chefs on the field who touch a walker now. */
function chefsAtWalkers(state: MatchState): number {
  const env = state.env.find((e) => e.id === "walkers");
  if (env?.id !== "walkers") return 0;
  const reach = tuning().chefRadius + tuning().walkerRadius + 1e-6;
  const all = walkersAt(state.level, env.def, state.tick - env.sinceTick);
  return state.players.filter(
    ({ present, outUntilTick, body }) =>
      present &&
      outUntilTick === null &&
      all.some((w) => (w.x - body.x) ** 2 + (w.y - body.y) ** 2 <= reach * reach),
  ).length;
}

/** Chefs on the field whose input steers them at a closed dynamic tile right in front of them. */
function chefsAtClosedPlanks(state: MatchState, inputs: Partial<Record<Slot, StepInput>>): number {
  const near = tuning().chefRadius + 0.05;
  return state.players.filter(({ present, outUntilTick, slot, body }) => {
    const { mx = 0, my = 0 } = inputs[slot] ?? {};
    if (!present || outUntilTick !== null) return false;
    const isClosed = (x: number, y: number): boolean =>
      isDynamicTile(state, Math.floor(x), Math.floor(y)) &&
      !isWalkableTile(state.level, Math.floor(x), Math.floor(y));
    return (
      (mx !== 0 && isClosed(body.x + Math.sign(mx) * near, body.y)) ||
      (my !== 0 && isClosed(body.x, body.y + Math.sign(my) * near))
    );
  }).length;
}

/** Embers in the air: drawn from the match rng, but not landed. */
function embersInAir(state: MatchState): number {
  const env = state.env.find((e) => e.id === "eruption");
  return env?.id === "eruption" ? env.embers.length : 0;
}

/**
 * Counts gangplank crossings: per slot, the last deck tile before it stepped onto a dynamic tile, and
 * that dynamic tile. Leaving onto a deck tile on the other side of it (negative dot product) counts.
 */
function createCrossingCounter(): (state: MatchState) => number {
  const entered = new Map<Slot, { from: TilePos; via: TilePos }>();
  const lastDeck = new Map<Slot, TilePos>();
  return (state) => {
    let n = 0;
    for (const p of state.players) {
      if (!p.present) continue;
      const here = { x: Math.floor(p.body.x), y: Math.floor(p.body.y) };
      if (isDynamicTile(state, here.x, here.y)) {
        const from = lastDeck.get(p.slot);
        if (!entered.has(p.slot) && from !== undefined) entered.set(p.slot, { from, via: here });
        continue;
      }
      const e = entered.get(p.slot);
      if (e !== undefined) {
        const dot =
          (e.from.x - e.via.x) * (here.x - e.via.x) + (e.from.y - e.via.y) * (here.y - e.via.y);
        if (dot < 0) n += 1;
        entered.delete(p.slot);
      }
      lastDeck.set(p.slot, here);
    }
    return n;
  };
}

/** The clean dishes of every station: on its stack, on its rack, and whether a stack holds its last dish filled. */
function dishPlaces(state: MatchState) {
  return state.level.stations.map((s) => ({
    id: s.id,
    type: s.type,
    clean: s.clean,
    racked: s.rackPlates + s.rackBowls,
    filled: stackKind(s.type) !== null && s.itemId !== null,
  }));
}

/** Runs a fuzz match (see the brief of Task 20): ticks of play after the countdown, inputs only. */
export function runFuzz(o: FuzzOptions): FuzzResult {
  const state = newMatch({ level: o.level, slots: o.slots, seed: o.seed });
  const rng = createRng((o.seed ^ INPUT_SEED_MASK) >>> 0);
  const d = createDriver(state, { checkInvariants: false });
  d.until((s) => s.phase === "playing", state.startsAtTick);

  const roles = new Map<Slot, Role>(o.slots.map((slot, i) => [slot, o.roles?.[i] ?? "random"]));
  const plans = new Map<Slot, Plan>();
  const visited = new Map<Slot, number>();
  const claims = new Map<Slot, string>();
  const reconnectAt = new Map<Slot, number>();
  const violations: string[] = [];
  const hashes: number[] = [];
  let replay: string | null = null;
  let dirtyReturns = 0;
  let missesOnCounters = 0;
  let lostToWater = 0;
  let absentPutDowns = 0;
  const dishes = { rackTakes: 0, rackEmptied: 0, rackReturns: 0, lastDishes: 0, dishesBack: 0 };
  let respawnsScheduled = 0;
  let respawns = 0;
  let crossings = 0;
  let embersOnChefs = 0;
  let walkerPushes = 0;
  let closedPlanks = 0;
  const countCrossings = createCrossingCounter();
  // Players are never taken out of the array (removePlayer clears `present`): a flying item's
  // thrower slot must stay valid for the rest of the match.
  const roster = state.players.map((p) => p.slot).join(",");
  let waiting = new Set<PendingRespawn>(state.pendingRespawns);
  let inputs: Partial<Record<Slot, StepInput>> = {};

  const fail = (i: number, messages: string[]): void => {
    for (const m of messages) {
      if (violations.length < MAX_VIOLATIONS) violations.push(`tick ${state.tick}: ${m}`);
    }
    replay ??=
      `runFuzz({ level: "${o.level.id}", slots: [${o.slots.join(", ")}], seed: ${o.seed}, ` +
      `ticks: ${o.ticks}, removeAtTick: ${o.removeAtTick ?? "none"}, ` +
      `roles: [${o.roles?.join(", ") ?? ""}] }): first failure at tick ` +
      `${state.tick} (fuzz tick ${i}); inputs fed for it: ${JSON.stringify(inputs)}`;
  };

  for (let i = 0; i < o.ticks && state.phase === "playing"; i++) {
    if (rng.next() < TOGGLE_CHANCE) {
      const present = state.players.filter((p) => p.present);
      const p = present[rng.int(present.length)];
      if (p !== undefined) {
        setPlayerConnected(state, p.slot, !p.connected);
        plans.delete(p.slot);
        if (!p.connected && roles.get(p.slot) !== "random") {
          reconnectAt.set(p.slot, i + between(rng, RECONNECT_MIN_TICKS, RECONNECT_MAX_TICKS));
        }
      }
    }
    for (const [slot, at] of reconnectAt) {
      if (at !== i) continue;
      reconnectAt.delete(slot);
      setPlayerConnected(state, slot, true);
    }
    if (i === o.removeAtTick) {
      const last = state.players.filter((p) => p.present).at(-1);
      if (last !== undefined) {
        if (last.heldItemId !== null) absentPutDowns += 1;
        removePlayer(state, last.slot);
        plans.delete(last.slot);
      }
    }

    inputs = {};
    for (const p of state.players) {
      if (!p.present || !p.connected) continue;
      const ctx: PlanCtx = { state, slot: p.slot, rng, visited, claims };
      let input: StepInput | null = null;
      for (let tries = 0; input === null && tries < PLAN_TRIES; tries++) {
        let plan = plans.get(p.slot);
        if (plan === undefined || tries > 0) {
          plan = rolePlan(roles.get(p.slot) ?? "random", ctx);
          plans.set(p.slot, plan);
        }
        input = plan();
      }
      inputs[p.slot] = input ?? {};
    }

    o.before?.(state);
    const next = state.tick + 1;
    for (const r of state.pendingReturns) if (r.atTick === next) dirtyReturns += 1;
    const flying = flights(state);
    const absent = absentHolders(state);
    const before = dishPlaces(state);
    const eventsBefore = d.events.length;
    embersOnChefs += embersOverChefs(state);
    try {
      d.step(inputs);
    } catch (err) {
      fail(i, [`threw ${err instanceof Error ? err.message : String(err)}`]);
      break;
    }
    for (const [id, tile] of flying) {
      const loc = state.items.get(id)?.loc;
      if (loc === undefined) lostToWater += 1;
      if (loc?.kind !== "onStation") continue;
      const station = state.level.stations[loc.stationId - 1];
      if (station?.x !== tile.x || station.y !== tile.y) missesOnCounters += 1;
    }
    for (const p of state.players) {
      if (absent.includes(p.slot) && p.heldItemId === null) absentPutDowns += 1;
    }
    const now = new Set<PendingRespawn>(state.pendingRespawns);
    for (const r of now) if (!waiting.has(r)) respawnsScheduled += 1;
    const back = [...waiting].filter((r) => !now.has(r));
    respawns += back.length;
    waiting = now;
    const washes = d.events.slice(eventsBefore).filter((e) => e.e === "washDone").length;
    for (const [i, s] of dishPlaces(state).entries()) {
      const was = before[i];
      if (was === undefined) continue;
      if (s.type === "dish-rack") {
        const byChefs = s.racked - was.racked - washes; // every level here has one sink and one rack
        if (byChefs < 0) dishes.rackTakes -= byChefs;
        if (byChefs > 0) dishes.rackReturns += byChefs;
        if (s.racked === 0 && was.racked > 0) dishes.rackEmptied += 1;
      }
      if (s.filled && !was.filled) dishes.lastDishes += 1;
      if (s.clean > was.clean && !back.some((r) => r.homeStationId === s.id))
        dishes.dishesBack += 1;
    }
    crossings += countCrossings(state);
    walkerPushes += chefsAtWalkers(state);
    closedPlanks += chefsAtClosedPlanks(state, inputs);
    const rosterNow = state.players.map((p) => p.slot).join(",");
    const broken = [
      ...checkInvariants(state),
      ...itemsOnFloor(state),
      ...(rosterNow === roster ? [] : [`players changed from [${roster}] to [${rosterNow}]`]),
      ...(o.check?.(state) ?? []),
    ];
    if (broken.length > 0) fail(i, broken);
    if (o.traceHashes === true) hashes.push(stateHash(state));
  }

  const eventCounts: Record<string, number> = {};
  for (const e of d.events) eventCounts[e.e] = (eventCounts[e.e] ?? 0) + 1;
  const count = (e: string): number => eventCounts[e] ?? 0;
  return {
    digest: stateDigest(state),
    eventLog: JSON.stringify(d.events),
    violations,
    eventCounts,
    hashes,
    replay,
    refusedInputs: d.refused.length,
    dirtyReturns,
    totals: {
      throws: count("throw"),
      catches: count("catch"),
      fireStarts: count("fireStart"),
      fireSpreads:
        (rngDraws(state) ?? 0) - count("orderNew") - count("emberLanded") - embersInAir(state),
      fireOuts: count("fireOut"),
      missesOnCounters,
      lostToWater,
      absentPutDowns,
      ...dishes,
      respawnsScheduled,
      respawns,
      crossings,
      knockOuts: count("knockedOut"),
      embersOnChefs,
      sprayedTiles: d.events.filter((e) => e.e === "floorFireOut" && e.sprayed).length,
      walkerPushes,
      closedPlanks,
    },
  };
}
