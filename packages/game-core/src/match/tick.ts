// One simulation tick (contracts §3.15). The order of the steps is the contract's; every system is
// called at its numbered step, and nothing may be reordered.
import type { GameEvent } from "@kc/shared";
import { INPUT_CREDITS_MAX, INPUT_STALE_TICKS } from "@kc/shared";
import { ticks, tuning } from "../content";
import { afterMoveStep, hitByCars, tickEnvironment } from "../environment";
import { resolveInteract, resolvePrep, resolveThrow, stepFlights } from "../interaction";
import { putDownForChef } from "../items";
import { spawnOrder, tickOrders } from "../orders";
import { resolveChefPushes, stepMovement, TICK_DT, toMoveInput, type ChefBody } from "../physics";
import { tickFire, tickHeat, tickReturnsAndRespawns } from "../processing";
import { takeTickInputs } from "./inputQueue";
import type { MatchState, PlayerState } from "./types";

/** The countdown numbers announced before play, n seconds before startsAtTick (contracts §3.15 step 2). */
const COUNTDOWN_NUMBERS = [3, 2, 1] as const;

/** The move of a chef nobody steers. */
const NO_MOVE = Object.freeze({ mx: 0, my: 0, dash: false });

/**
 * One step towards rest for a chef nobody steers; it costs a credit, like the step of an input, so
 * the steps never outnumber the ticks by more than the bank. A chef at rest takes no step.
 */
function brake(state: MatchState, p: PlayerState, dt: number): void {
  const b = p.body;
  if (b.vx === 0 && b.vy === 0 && b.dashTicks === 0 && b.dashCooldownTicks === 0) return;
  p.input.credits -= 1; // step 3 has just added one
  stepMovement(b, NO_MOVE, state.level.world, dt);
}

/** Step 5 for a chef who is out: its inputs are taken and acknowledged, and do nothing. */
function skipInputs(p: PlayerState): void {
  p.activity.chopping = false;
  p.activity.washing = false;
  p.activity.spraying = false;
  p.input.lastPrep = false;
  if (!p.connected) return;
  for (const input of takeTickInputs(p.input)) p.input.ackSeq = input.seq;
}

/**
 * Step 5 for one present player who is not out: its inputs in seq order, after each of them what the
 * environment does to a chef who moved (as the client predicts it, input by input), then prep once
 * with the last input's prep. A tick without an input has that push once, so a chef who is silent,
 * standing or disconnected is still pushed.
 * When none is there yet, the chef waits where it is and its work goes on: the late input still
 * moves it, so a step in its place would be one too many. Disconnected, or with nothing received
 * for INPUT_STALE_TICKS, it comes to rest and stops working.
 */
function stepPlayer(state: MatchState, p: PlayerState, dt: number, events: GameEvent[]): void {
  p.activity.chopping = false;
  p.activity.washing = false;
  p.activity.spraying = false;
  const q = p.input;
  const inputs = p.connected ? takeTickInputs(q) : [];
  for (const input of inputs) {
    const before = { x: p.body.x, y: p.body.y };
    stepMovement(p.body, toMoveInput(input), state.level.world, dt);
    if (input.interact === true) resolveInteract(state, p.slot, events);
    if (input.throw === true) resolveThrow(state, p.slot, events);
    afterMoveStep(state.level, state.env, state.tick, before, p.body);
    q.ackSeq = input.seq;
    q.lastPrep = input.prep === true;
  }
  const unsteered =
    inputs.length === 0 && (!p.connected || q.ticksSinceReceived >= INPUT_STALE_TICKS);
  if (inputs.length === 0) {
    const before = { x: p.body.x, y: p.body.y };
    if (unsteered) brake(state, p, dt);
    afterMoveStep(state.level, state.env, state.tick, before, p.body);
  }
  resolvePrep(state, p.slot, !unsteered && q.lastPrep, events);
}

/**
 * Step 11: each present, disconnected player with t − disconnectedAtTick ≥
 * ticks(disconnectDropSeconds) who holds an item puts it on the nearest free counter
 * (putDownForChef), in slot order.
 */
function putDownDisconnectedItems(state: MatchState, t: number, events: GameEvent[]): void {
  const dropAfter = ticks(tuning().disconnectDropSeconds);
  for (const p of state.players) {
    const since = p.disconnectedAtTick;
    if (!p.present || p.connected || since === null || p.heldItemId === null) continue;
    if (t - since >= dropAfter) putDownForChef(state, p.slot, events);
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
    spawnOrder(state, events);
    state.nextOrderTick = t + ticks(tuning().secondOrderDelaySeconds);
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

  // 4. Environment, on every playing tick: the clients extrapolate the phase cycle from the last
  // EnvSnap, which only matches if each toggle happens exactly at sinceTick + duration.
  tickEnvironment(state, events);

  // 4b. Knocked-out chefs whose time is over come back; their bodies already stand at the spawn.
  for (const p of state.players) {
    if (!p.present || p.outUntilTick !== t) continue;
    p.outUntilTick = null;
    events.push({ e: "chefBack", slot: p.slot });
  }

  // 5. Players, in slot order (state.players is sorted by slot).
  for (const p of state.players) {
    if (!p.present) continue;
    if (p.outUntilTick === null) stepPlayer(state, p, dt, events);
    else skipInputs(p);
  }

  // 6. Chef push, after every chef has moved, without the chefs who are out.
  const bodies: ChefBody[] = [];
  for (const p of state.players) if (p.present && p.outUntilTick === null) bodies.push(p.body);
  resolveChefPushes(bodies, state.level.world);

  hitByCars(state, events); // 6b. Cars knock chefs out.

  stepFlights(state, events); // 7. Flights, in item id order.
  tickHeat(state, events); // 8. Heat.
  tickFire(state, events); // 9. Fire: burn, then spread (one rng draw per spread with a candidate).
  tickReturnsAndRespawns(state, events); // 10. Returns and respawns.
  putDownDisconnectedItems(state, t, events); // 11. What disconnected chefs hold.
  tickOrders(state, events); // 12. Orders: expire, then spawn.

  // 13. The events of this tick.
  return events;
}
