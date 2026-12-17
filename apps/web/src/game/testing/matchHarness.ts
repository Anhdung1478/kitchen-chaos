// The real simulation behind a scripted network, driving a Predictor the way the match runtime
// will: the server is game-core's createMatch / queueInput / tickMatch (public index only), the
// links delay, drop, duplicate, reorder or stall messages, and the client starts stepping on the
// first snapshot at or after startsAtTick. Test-only: no production module imports this file.
import { getLevel } from "@kc/game-content";
import {
  createMatch,
  ENV_MECHANICS,
  getPlayer,
  loadLevel,
  queueInput,
  removePlayer,
  TICK_DT,
  tickMatch,
  type MatchState,
  type PlayerState,
} from "@kc/game-core";
import { SNAPSHOT_EVERY_TICKS, TICK_RATE, type EnvSnap } from "@kc/shared";
import type { InputMsg, PlayerSnap } from "../../net/protocol";
import { bodyFromOwnSnap, createPredictionWorld, type ChefBody } from "../coreAdapter";
import type { InputFrame } from "../inputSampler";
import { Predictor, type Reconciliation } from "../prediction";
import { quantiseOwnSnap } from "./fakeServer";

/** When messages arrive. Each returns the ticks at which a copy is delivered: [] = lost. */
export interface LinkPlan {
  /** An input the client sent at tick t reaches the server before server tick d (d > t). */
  up(t: number): readonly number[];
  /** The snapshot of server tick t reaches the client at client tick d (d ≥ t). */
  down(t: number): readonly number[];
}

/** Fixed one-way delays, in ticks. Inputs need at least 1: they are sent after the server's tick. */
export function fixedLink(upTicks: number, downTicks: number): LinkPlan {
  return { up: (t) => [t + Math.max(1, upTicks)], down: (t) => [t + downTicks] };
}

/** `base`, except that everything due in [from, from + ticks) is held and delivered at from + ticks. */
export function stalledLink(base: LinkPlan, from: number, ticks: number): LinkPlan {
  const hold = (ds: readonly number[]): number[] =>
    ds.map((d) => (d >= from && d < from + ticks ? from + ticks : d));
  return { up: (t) => hold(base.up(t)), down: (t) => hold(base.down(t)) };
}

/**
 * `base` delays plus a seeded jitter of 0…`maxJitter` ticks each way, kept in order (a stream
 * never overtakes itself): bunched arrivals give the server both empty-queue repeat ticks and
 * catch-up ticks.
 */
export function jitteredLink(base: number, maxJitter: number, seed: number): LinkPlan {
  const rnd = seeded(seed);
  let lastUp = 0;
  let lastDown = 0;
  return {
    up: (t) => {
      lastUp = Math.max(lastUp, t + Math.max(1, base) + Math.floor(rnd() * (maxJitter + 1)));
      return [lastUp];
    },
    down: (t) => {
      lastDown = Math.max(lastDown, t + base + Math.floor(rnd() * (maxJitter + 1)));
      return [lastDown];
    },
  };
}

/** A deterministic PRNG (mulberry32) for scripts and link plans. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function frame(mx: -1 | 0 | 1, my: -1 | 0 | 1, dash = false): InputFrame {
  return { mx, my, dash, interact: false, throw: false, prep: false };
}

/**
 * A long input script: a fixed opening (into the top-left corner, a dash into it, a slide along
 * the top wall with a dash, a dash into the island), then held directions of 1–40 ticks chosen by
 * `seed`, a dash at the start of one hold in five, presses and prep at random.
 */
export function wanderScript(seed: number): (i: number) => InputFrame {
  const opening: InputFrame[] = [];
  const hold = (n: number, f: InputFrame): void => {
    for (let i = 0; i < n; i++) opening.push(f);
  };
  hold(40, frame(-1, -1)); // into the top-left corner
  hold(1, frame(-1, -1, true)); // dash into the corner
  hold(30, frame(-1, -1));
  hold(10, frame(1, -1)); // slide right along the top wall
  hold(1, frame(1, -1, true)); // dash along it
  hold(50, frame(1, -1));
  hold(1, frame(0, 1, true)); // dash down into the island
  hold(40, frame(0, 1));
  const rnd = seeded(seed);
  const dirs: readonly (-1 | 0 | 1)[] = [-1, 0, 1];
  const rest: InputFrame[] = [];
  return (i) => {
    if (i < opening.length) return opening[i]!;
    while (rest.length <= i - opening.length) {
      const mx = dirs[Math.floor(rnd() * 3)]!;
      const my = dirs[Math.floor(rnd() * 3)]!;
      const n = 1 + Math.floor(rnd() * 40);
      const dashFirst = rnd() < 0.2;
      for (let k = 0; k < n; k++) {
        rest.push({
          mx,
          my,
          dash: dashFirst && k === 0,
          interact: rnd() < 0.02,
          throw: rnd() < 0.01,
          prep: rnd() < 0.1,
        });
      }
    }
    return rest[i - opening.length]!;
  };
}

export interface ScenarioOptions {
  /** The level to play (default starter-kitchen); its environment is fed to the predictor. */
  levelId?: string;
  /** Slot 0's centre at the start of the match, tiles (default: its spawn). */
  startAt?: { x: number; y: number };
  link: LinkPlan;
  /** The i-th input the local player (slot 0) sends, from 0, at client tick `t`. */
  script: (i: number, t: number) => InputFrame;
  durationSeconds: number;
  /** Slot 1's move at server tick t while playing; absent = slot 1 leaves at once (no pushes). */
  remote?: (t: number) => { mx: number; my: number };
  /** Inputs of slot 0 lost on the way to the server, by seq. */
  dropInput?: (seq: number) => boolean;
}

export interface ReconcileRecord {
  /** Client tick of the reconcile. */
  at: number;
  /** Server tick of the snapshot. */
  tick: number;
  ack: number;
  result: Reconciliation;
  /** The settling reconcile after the end (ack = nextSeq() − 1), not a snapshot's own. */
  settle: boolean;
}

export interface ScenarioResult {
  startsAtTick: number;
  endsAtTick: number;
  reconciles: ReconcileRecord[];
  /**
   * For every seq that was the last input the server applied in a tick: the distance between the
   * position predicted when that input was stepped and the server's position after the tick.
   */
  seqErrors: { seq: number; tick: number; error: number }[];
  /** The most inputs of slot 0 the server applied in one tick (2 = a catch-up tick). */
  maxAppliedPerTick: number;
  /** Playing ticks, after the first applied input, on which slot 0's queue was empty (a repeat). */
  repeatTicks: number;
  /** Server tick at which the first input of slot 0 was applied. */
  firstAppliedTick: number | null;
  /** Client tick of the first step. */
  firstStepAt: number | null;
  /** The rendered pose (alpha 1) changed before the first step. */
  movedBeforeStart: boolean;
  /** Largest distance between the rendered positions of two consecutive client ticks, before the end. */
  maxRenderStep: number;
  /** Rendered positions per client tick, after the end (the last SMOOTH_MS and beyond). */
  renderAfterEnd: { x: number; y: number }[];
  /** Inputs the client sent. */
  sent: number;
  predictor: Predictor;
  serverBody: Readonly<ChefBody>;
  /** Slot 0's server body after each server tick. */
  serverBodies: Map<number, Readonly<ChefBody>>;
  state: MatchState;
}

interface WireSnap {
  tick: number;
  ack: number;
  own: PlayerSnap;
  env: EnvSnap[];
  finished: boolean;
}

function enqueue<T>(q: Map<number, T[]>, at: number, item: T): void {
  const list = q.get(at);
  if (list === undefined) q.set(at, [item]);
  else list.push(item);
}

function take<T>(q: Map<number, T[]>, at: number): T[] {
  const list = q.get(at) ?? [];
  q.delete(at);
  return list;
}

function mustPlayer(state: MatchState, slot: 0 | 1): PlayerState {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p;
}

const MS_PER_TICK = 1000 / TICK_RATE;
/** Client ticks simulated after the match end, to watch the last correction settle. */
const AFTER_END_TICKS = 30;

/** Runs one match from tick 0 to past its end. */
export function runScenario(opts: ScenarioOptions): ScenarioResult {
  const level = {
    ...getLevel(opts.levelId ?? "starter-kitchen"),
    durationSeconds: opts.durationSeconds,
  };
  const state = createMatch({
    matchId: "00000000-0000-4000-8000-0000000000aa",
    level,
    seed: 7,
    players: [
      { slot: 0, userId: "u0", chefId: "tomato", displayName: "Local" },
      { slot: 1, userId: "u1", chefId: "basil", displayName: "Remote" },
    ],
  });
  if (opts.remote === undefined) removePlayer(state, 1);
  const local = mustPlayer(state, 0);
  if (opts.startAt !== undefined) {
    local.body.x = opts.startAt.x;
    local.body.y = opts.startAt.y;
  }
  const envSnaps = (): EnvSnap[] => state.env.map((e) => ENV_MECHANICS[e.id].toSnap(e));

  // match:start: the keyframe's own entry and ack; the client's own copy of the level.
  const world = createPredictionWorld(loadLevel(level, 2));
  const predictor = new Predictor({
    world,
    initial: bodyFromOwnSnap(quantiseOwnSnap(0, local.body)),
    firstSeq: local.input.ackSeq + 1,
    snapshotTick: state.tick,
  });
  predictor.setEnv(envSnaps());

  const upQ = new Map<number, InputMsg[]>();
  const downQ = new Map<number, WireSnap[]>();
  const predictedAt = new Map<number, { x: number; y: number }>();
  const reconciles: ReconcileRecord[] = [];
  const serverBodies = new Map<number, Readonly<ChefBody>>();
  const seqErrors: { seq: number; tick: number; error: number }[] = [];
  const renderAfterEnd: { x: number; y: number }[] = [];
  const pose = { x: 0, y: 0, facing: 0 };
  const startPose = { x: 0, y: 0, facing: 0 };
  predictor.renderPose(1, 0, startPose);
  let lastX = startPose.x;
  let lastY = startPose.y;
  let started = false;
  let ended = false;
  let endAt = 0;
  let sent = 0;
  let remoteSeq = 0;
  let firstAppliedTick: number | null = null;
  let firstStepAt: number | null = null;
  let movedBeforeStart = false;
  let maxRenderStep = 0;
  let maxAppliedPerTick = 0;
  let repeatTicks = 0;
  const limit = state.endsAtTick + 600;

  for (let t = 1; !ended || t <= endAt + AFTER_END_TICKS; t++) {
    if (t > limit) throw new Error("runScenario: the match never ended on the client");

    // Server tick t.
    if (state.phase !== "finished") {
      for (const msg of take(upQ, t)) queueInput(state, 0, msg);
      if (opts.remote !== undefined && state.phase === "playing") {
        const m = opts.remote(t);
        remoteSeq += 1;
        queueInput(state, 1, { seq: remoteSeq, mx: m.mx, my: m.my, prep: false });
      }
      const ackBefore = local.input.ackSeq;
      const waitingBefore = local.input.queue.length;
      if (waitingBefore === 0 && firstAppliedTick !== null && state.phase === "playing") {
        repeatTicks += 1;
      }
      tickMatch(state, TICK_DT);
      maxAppliedPerTick = Math.max(maxAppliedPerTick, waitingBefore - local.input.queue.length);
      serverBodies.set(state.tick, { ...local.body });
      const ack = local.input.ackSeq;
      if (ack !== ackBefore) {
        firstAppliedTick ??= state.tick;
        const p = predictedAt.get(ack);
        if (p !== undefined) {
          const error = Math.hypot(p.x - local.body.x, p.y - local.body.y);
          seqErrors.push({ seq: ack, tick: state.tick, error });
        }
      }
      const finished = (state.phase as string) === "finished";
      if (state.tick % SNAPSHOT_EVERY_TICKS === 0 || finished) {
        const snap: WireSnap = {
          tick: state.tick,
          ack,
          own: quantiseOwnSnap(0, local.body),
          env: envSnaps(),
          finished,
        };
        for (const d of opts.link.down(state.tick)) enqueue(downQ, Math.max(d, t), snap);
      }
    }

    // Client tick t.
    const now = t * MS_PER_TICK;
    for (const snap of take(downQ, t)) {
      if (ended) continue;
      if (snap.tick >= state.startsAtTick) started = true;
      predictor.setEnv(snap.env);
      const result = predictor.reconcile(snap.own, snap.ack, now, snap.tick);
      reconciles.push({ at: t, tick: snap.tick, ack: snap.ack, result, settle: false });
      if (snap.finished) {
        // The end: inputs still pending will never be applied. Settle on the server's state.
        ended = true;
        endAt = t;
        const ack = predictor.nextSeq() - 1;
        const result = predictor.reconcile(snap.own, ack, now, snap.tick);
        reconciles.push({ at: t, tick: snap.tick, ack, result, settle: true });
      }
    }
    if (started && !ended) {
      firstStepAt ??= t;
      const msg = predictor.step(opts.script(sent, t));
      sent += 1;
      predictedAt.set(msg.seq, { x: predictor.current.x, y: predictor.current.y });
      const ds = opts.dropInput?.(msg.seq) === true ? [] : opts.link.up(t);
      for (const d of ds) enqueue(upQ, Math.max(d, t + 1), msg);
    }

    predictor.renderPose(1, now, pose);
    if (!started && (pose.x !== startPose.x || pose.y !== startPose.y)) movedBeforeStart = true;
    if (!ended) maxRenderStep = Math.max(maxRenderStep, Math.hypot(pose.x - lastX, pose.y - lastY));
    lastX = pose.x;
    lastY = pose.y;
    if (ended) renderAfterEnd.push({ x: pose.x, y: pose.y });
  }

  return {
    startsAtTick: state.startsAtTick,
    endsAtTick: state.endsAtTick,
    reconciles,
    seqErrors,
    maxAppliedPerTick,
    repeatTicks,
    firstAppliedTick,
    firstStepAt,
    movedBeforeStart,
    maxRenderStep,
    renderAfterEnd,
    sent,
    predictor,
    serverBody: local.body,
    serverBodies,
    state,
  };
}
