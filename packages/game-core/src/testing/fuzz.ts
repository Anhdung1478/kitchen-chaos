// The match fuzz harness: chefs, random or guided (guided.ts), play through queueInput + tickMatch
// only (via the driver), and every invariant is checked after every tick. All its randomness comes
// from its own seeded generator, never from the match's rng, so a run replays exactly from its
// options. Never imported by non-test source.
import type { LevelDef } from "@kc/game-content";
import { checkInvariants } from "../items";
import { removePlayer, setPlayerConnected, type MatchState, type Slot } from "../match";
import { createRng } from "../rng";
import { stateDigest, stateHash } from "./digest";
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
  /** Extra checks after every tick, reported like invariant violations (tests of the harness). */
  check?: (state: MatchState) => string[];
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

    const next = state.tick + 1;
    for (const r of state.pendingReturns) if (r.atTick === next) dirtyReturns += 1;
    try {
      d.step(inputs);
    } catch (err) {
      fail(i, [`threw ${err instanceof Error ? err.message : String(err)}`]);
      break;
    }
    const broken = [...checkInvariants(state), ...(o.check?.(state) ?? [])];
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
    dirtyReturns,
  };
}
