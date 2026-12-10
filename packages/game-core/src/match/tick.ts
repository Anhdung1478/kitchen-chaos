// One simulation tick (contracts §3.15). The order of the steps is the contract's; later tasks
// plug their systems in at the anchor comments, one line each, without reordering anything.
import type { GameEvent } from "@kc/shared";
import { INPUT_CREDITS_MAX } from "@kc/shared";
import { ticks, tuning } from "../content";
import { dropHeldNearChef } from "../items";
import { resolveChefPushes, stepMovement, TICK_DT, toMoveInput, type ChefBody } from "../physics";
import { takeTickInputs, type TickInput } from "./inputQueue";
import type { MatchState, PlayerState } from "./types";

/** The countdown numbers announced before play, n seconds before startsAtTick (contracts §3.15 step 2). */
const COUNTDOWN_NUMBERS = [3, 2, 1] as const;

/** A disconnected player's input for one tick: no move, no prep, no presses; never acknowledged. */
function neutralInput(p: PlayerState): TickInput {
  return { input: { seq: p.input.ackSeq, mx: 0, my: 0, prep: false }, real: false };
}

/** Step 5 for one present player: its inputs in seq order, then prep once. */
function stepPlayer(state: MatchState, p: PlayerState, dt: number): void {
  p.activity.chopping = false;
  p.activity.washing = false;
  p.activity.spraying = false;
  const inputs = p.connected ? takeTickInputs(p.input) : [neutralInput(p)];
  for (const { input, real } of inputs) {
    stepMovement(p.body, toMoveInput(input), state.level.world, dt);
    // step 5: interact (resolveInteract) — wired by Task 19
    // step 5: throw (resolveThrow) — wired by Task 24
    if (real) {
      p.input.ackSeq = input.seq;
      p.input.lastMx = input.mx;
      p.input.lastMy = input.my;
      p.input.lastPrep = input.prep === true;
    }
  }
  // step 5: prep (resolvePrep) — wired by Task 19
}

/**
 * Step 11: each present, disconnected player with t − disconnectedAtTick ≥
 * ticks(disconnectDropSeconds) who holds an item drops it (dropHeldNearChef), in slot order.
 */
function dropDisconnectedItems(state: MatchState, t: number, events: GameEvent[]): void {
  const dropAfter = ticks(tuning().disconnectDropSeconds);
  for (const p of state.players) {
    const since = p.disconnectedAtTick;
    if (!p.present || p.connected || since === null || p.heldItemId === null) continue;
    if (t - since >= dropAfter) dropHeldNearChef(state, p.slot, events);
  }
}

/** Simulates exactly one tick (§3.15). dt must be TICK_DT. Returns the events of that tick. No-op returning [] once finished. */
export function tickMatch(state: MatchState, dt: number): GameEvent[] {
  // 1. Finished, dt, tick, pending events.
  if (state.phase === "finished") return [];
  if (dt !== TICK_DT) throw new Error(`tickMatch: dt must be TICK_DT, got ${dt}`);
  state.tick += 1;
  const t = state.tick;
  const events = state.pendingEvents;
  state.pendingEvents = [];

  // 2. Phase.
  for (const n of COUNTDOWN_NUMBERS) {
    if (t === state.startsAtTick - ticks(n)) events.push({ e: "countdown", n });
  }
  if (t === state.startsAtTick) {
    state.phase = "playing";
    events.push({ e: "countdown", n: 0 });
    // step 2: first order (spawnOrder, nextOrderTick) — wired by Task 19
  }
  if (t === state.endsAtTick) {
    state.phase = "finished";
    return events;
  }
  if (state.phase === "countdown") return events;

  // 3. Budget, for every present player, connected or not.
  for (const p of state.players) {
    if (!p.present) continue;
    p.input.credits = Math.min(INPUT_CREDITS_MAX, p.input.credits + 1);
    p.input.ticksSinceReceived += 1;
  }

  // step 4: environment (tickEnvironment) — wired by Task 24

  // 5. Players, in slot order (state.players is sorted by slot).
  for (const p of state.players) {
    if (p.present) stepPlayer(state, p, dt);
  }

  // 6. Chef push, after every chef has moved.
  const bodies: ChefBody[] = [];
  for (const p of state.players) if (p.present) bodies.push(p.body);
  resolveChefPushes(bodies, state.level.world);

  // step 7: flights (stepFlights) — wired by Task 24
  // step 8: heat (tickHeat) — wired by Task 19
  // step 9: fire (tickFire) — wired by Task 24
  // step 10: returns and respawns (tickReturnsAndRespawns) — wired by Task 19
  dropDisconnectedItems(state, t, events); // 11. Disconnect drops.
  // step 12: orders (tickOrders) — wired by Task 19

  // 13. The events of this tick.
  return events;
}
