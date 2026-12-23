// The read-only `window.__kcDebug` hook for end-to-end tests (track-web.md "Test hooks"). Installed
// only in test mode or with VITE_KC_DEBUG=1. Every getter returns a fresh deep-frozen copy, so
// changing a result cannot change the game.
import {
  carsAt,
  planksAt,
  walkersAt,
  type InteractRule,
  type PrepKind,
  type Target,
} from "@kc/game-core";
import type { GameEvent, GraphicsQuality, ItemLoc, MatchResult, RoomState } from "../net/protocol";
import { TICK_RATE } from "../net/protocol";
import { useMatchHud } from "../state/matchHud";
import { useRoom, type ConnectionStatus } from "../state/room";
import { useSettings } from "../state/settings";
import { useSession } from "../state/session";
import { useTargetStore } from "../state/target";
import {
  activeGraphics,
  blockoutCount,
  programCount,
  failedProgramCount,
  reducedMotionOn,
  warmupDone,
  type ActiveGraphics,
} from "./graphicsInfo";
import { isOut } from "./coreAdapter";
import { useRuntimeHolder } from "./matchController";
import { gangplankLook } from "../scene/gangplank";
import type { MatchRuntime, RuntimePhase, RuntimeStats } from "./runtime";

/** game-core's Target of the local chef (from the target store). */
export type DebugTarget = Target;

/** The local chef's prompt as the HUD shows it (from the target store). */
export interface DebugPrompt {
  /** The InteractRule kind, or null when the rule is a reject or there is no prompt. */
  e: Exclude<InteractRule["kind"], "reject"> | null;
  /** The PrepKind, or null. */
  space: PrepKind | null;
}

export interface DebugMatch {
  matchId: string;
  levelId: string;
  mySlot: number;
  phase: RuntimePhase;
  /** The last applied snapshot's tick. */
  tick: number;
  timeLeft: number;
  score: number;
  combo: number;
  orders: { id: number; recipeId: string; timeLeft: number }[];
  /** Present players, server-confirmed; tiles, facing byte 0–255. */
  players: {
    slot: number;
    x: number;
    y: number;
    facing: number;
    heldItemId: number | null;
    connected: boolean;
  }[];
  /** The predicted local chef. */
  me: { x: number; y: number; facing: number; seq: number; ack: number; pending: number };
  /** loc as on the wire (centi-tiles). */
  items: {
    id: number;
    def: string;
    state: string | null;
    method: string | null;
    progress: number;
    loc: ItemLoc;
  }[];
  stations: {
    id: number;
    type: string;
    x: number;
    y: number;
    onFire: boolean;
    plates: number;
    bowls: number;
  }[];
  target: DebugTarget | null;
  prompt: DebugPrompt;
  /**
   * Environment mechanics at the tick the prediction is at; null or an empty list when the level has
   * none of that kind. The burning tiles and `out` are the server's word in the last snapshot.
   */
  env: {
    gangplank: "extended" | "retracted" | null;
    /** The people on the field; centres in tiles. */
    walkers: { x: number; y: number }[];
    /** The cars on the field, or up to 2 tiles outside it; centres in tiles. */
    cars: { x: number; y: number }[];
    /** Per turning plank: it rests and joins two baskets. */
    planks: boolean[];
    /** The burning floor tiles, "x,y". */
    floorFires: string[];
    /** The local chef is knocked out. */
    out: boolean;
  };
}

export interface KcDebug {
  readonly version: 1;
  route(): string;
  session(): { userId: string; username: string; displayName: string } | null;
  connection(): ConnectionStatus;
  room(): RoomState | null;
  match(): DebugMatch | null;
  result(): MatchResult | null;
  saved(): { matchId: string; personalBest: boolean } | null;
  events(sinceIndex?: number): { index: number; event: GameEvent }[];
  stats(): RuntimeStats;
  /** The quality setting, and what the live game canvas was made with (null without a canvas). */
  graphics(): {
    quality: GraphicsQuality;
    canvas: ActiveGraphics | null;
    /** `blockout`: a placeholder model is in the scene right now. */
    scene: { blockout: boolean };
    /**
     * `warmedUp`: the match scene's shaders were precompiled (never with a failed one); `reducedMotion`:
     * the scene holds still; `programs`: shader programs compiled so far; `failed`: of those, the ones
     * whose link failed.
     */
    render: { warmedUp: boolean; reducedMotion: boolean; programs: number; failed: number };
  };
}

declare global {
  interface Window {
    __kcDebug?: KcDebug;
  }
}

export interface DebugEnv {
  MODE: string;
  VITE_KC_DEBUG?: string;
}

export function isDebugEnabled(env: DebugEnv): boolean {
  return env.MODE === "test" || env.VITE_KC_DEBUG === "1";
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** A detached, deep-frozen copy. */
function snapshotOf<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** The tick the prediction is at. */
function tickOf(rt: MatchRuntime): number {
  return Math.max(rt.view.tick, rt.predictor?.predictedTick() ?? 0);
}

const plankLooks = new WeakMap<MatchRuntime, ReturnType<typeof gangplankLook>>();

/** The plank as the scene draws it: the latest EnvSnap at the tick the prediction is at. */
function gangplankOf(rt: MatchRuntime): "extended" | "retracted" | null {
  let look = plankLooks.get(rt);
  if (look === undefined) {
    look = gangplankLook(rt.level);
    plankLooks.set(rt, look);
  }
  const env = rt.view.env.get("gangplank");
  if (env === undefined) return null;
  const v = look(env, tickOf(rt));
  return v === null ? null : v.extension === 1 ? "extended" : "retracted";
}

function envOf(rt: MatchRuntime): DebugMatch["env"] {
  const { level, view } = rt;
  const env: DebugMatch["env"] = {
    gangplank: gangplankOf(rt),
    walkers: [],
    cars: [],
    planks: [],
    floorFires: [...view.floorFires.keys()],
    out: isOut(view.players.get(rt.mySlot) ?? { flags: 0 }),
  };
  for (const def of level.def.environment) {
    const snap = view.env.get(def.id);
    if (snap === undefined) continue;
    const ticks = tickOf(rt) - snap.since;
    if (def.id === "walkers")
      env.walkers = walkersAt(level, def, ticks).map(({ x, y }) => ({ x, y }));
    if (def.id === "cars") env.cars = carsAt(level, def, ticks).map(({ x, y }) => ({ x, y }));
    if (def.id === "turning-planks") env.planks = planksAt(level, def, ticks).map((p) => p.joined);
  }
  return env;
}

function describeMatch(rt: MatchRuntime): DebugMatch {
  const view = rt.view;
  const prompt = useTargetStore.getState().prompt;
  const predictor = rt.predictor;
  const own = rt.mySlot < 0 ? undefined : view.players.get(rt.mySlot);
  const me =
    predictor === null
      ? {
          x: own?.x ?? 0,
          y: own?.y ?? 0,
          facing: own?.facing ?? 0,
          seq: rt.start.keyframe.ack,
          ack: rt.start.keyframe.ack,
          pending: 0,
        }
      : {
          x: predictor.current.x,
          y: predictor.current.y,
          facing: predictor.current.facing,
          seq: predictor.nextSeq() - 1,
          ack: predictor.lastAck,
          pending: predictor.pendingCount(),
        };
  return {
    matchId: rt.start.matchId,
    levelId: rt.start.levelId,
    mySlot: rt.mySlot,
    phase: rt.phase,
    tick: view.tick,
    timeLeft: view.timeLeft,
    score: view.score,
    combo: view.combo,
    orders: view.orders.map((o) => ({
      id: o.id,
      recipeId: o.recipeId,
      timeLeft: Math.max(0, round1((o.expiresAtTick - view.tick) / TICK_RATE)),
    })),
    players: [...view.players.values()].map((p) => ({
      slot: p.slot,
      x: p.x,
      y: p.y,
      facing: p.facing,
      heldItemId: view.heldBy(p.slot)?.id ?? null,
      connected: p.connected,
    })),
    me,
    items: [...view.items.values()].map((item) => ({
      id: item.id,
      def: item.def,
      state: item.state,
      method: item.method,
      progress: item.progress,
      loc: view.itemSnaps.get(item.id)?.loc ?? { t: "floor", x: 0, y: 0 },
    })),
    stations: [...view.stations.values()].map((s) => ({
      id: s.id,
      type: s.type,
      x: s.x,
      y: s.y,
      onFire: s.onFire,
      plates: s.plates,
      bowls: s.bowls,
    })),
    target: prompt?.target ?? null,
    prompt: {
      e: prompt === null || prompt.interact.kind === "reject" ? null : prompt.interact.kind,
      space: prompt?.prep ?? null,
    },
    env: envOf(rt),
  };
}

const NO_STATS: RuntimeStats = {
  snapshots: 0,
  corrections: { smoothed: 0, snapped: 0 },
  inputsSent: 0,
};

function createKcDebug(): KcDebug {
  const runtime = (): MatchRuntime | null => useRuntimeHolder.getState().runtime;
  return {
    version: 1,
    route: () => globalThis.location?.pathname ?? "",
    session: () => {
      const user = useSession.getState().user;
      return user === null
        ? null
        : snapshotOf({ userId: user.id, username: user.username, displayName: user.displayName });
    },
    connection: () => useRoom.getState().status,
    room: () => snapshotOf(useRoom.getState().room),
    match: () => {
      const rt = runtime();
      return rt === null ? null : snapshotOf(describeMatch(rt));
    },
    result: () => snapshotOf(useMatchHud.getState().result),
    saved: () => {
      const saved = useMatchHud.getState().saved;
      if (saved === null) return null;
      const me = useSession.getState().user?.id;
      return snapshotOf({
        matchId: saved.matchId,
        personalBest: me === undefined ? false : saved.personalBests[me] === true,
      });
    },
    events: (sinceIndex) => snapshotOf([...(runtime()?.eventLog(sinceIndex) ?? [])]),
    stats: () => snapshotOf(runtime()?.stats() ?? NO_STATS),
    graphics: () =>
      snapshotOf({
        quality: useSettings.getState().value.graphics.quality,
        canvas: activeGraphics(),
        scene: { blockout: blockoutCount() > 0 },
        render: {
          warmedUp: warmupDone(),
          reducedMotion: reducedMotionOn(),
          programs: programCount(),
          failed: failedProgramCount(),
        },
      }),
  };
}

/** Installs `__kcDebug` on `target` when the build allows it (see isDebugEnabled). */
export function installDebugHook(target: { __kcDebug?: KcDebug }, env: DebugEnv): void {
  if (!isDebugEnabled(env)) return;
  target.__kcDebug = Object.freeze(createKcDebug());
}
