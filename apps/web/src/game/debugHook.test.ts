import type { LevelDef } from "@kc/game-content";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAYER_FLAG, type EnvSnap, type InputMsg } from "../net/protocol";
import { useMatchHud } from "../state/matchHud";
import { useSettings } from "../state/settings";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { useTargetStore } from "../state/target";
import { audioEngine } from "./audioBridge";
import { DEFAULT_BINDINGS } from "./bindings";
import {
  reportBlockouts,
  reportFailedPrograms,
  reportReducedMotion,
  reportWarmup,
  setProgramCounter,
  setActiveGraphics,
} from "./graphicsInfo";
import { installDebugHook, isDebugEnabled, type KcDebug } from "./debugHook";
import { InputSampler } from "./inputSampler";
import { useRuntimeHolder } from "./matchController";
import { MatchRuntime } from "./runtime";
import { LEVEL_BALLOONS, LEVEL_QUIET_VOLCANO, LEVEL_STREET } from "./testing/levels";
import {
  TEST_MATCH_ID,
  TEST_USER_IDS,
  makeDelta,
  makeItemSnap,
  makeKeyframe,
  makeMatchStart,
  makePlayerSnap,
} from "./testing/snapshots";

const USER = {
  id: TEST_USER_IDS[0],
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};

let runtime: MatchRuntime | null = null;
let now = 5000;
const sent: InputMsg[] = [];

function startRuntime(
  over: {
    levelId?: string;
    level?: LevelDef;
    tick?: number;
    env?: EnvSnap[];
  } = {},
): MatchRuntime {
  const players = [makePlayerSnap(0), makePlayerSnap(1)];
  const start = makeMatchStart({
    ...(over.levelId === undefined ? {} : { levelId: over.levelId }),
    ...(over.level === undefined ? {} : { level: over.level }),
    keyframe: makeKeyframe(over.tick ?? 0, {
      ...(over.env === undefined ? {} : { env: over.env }),
      players,
      orders: [{ id: 7, recipeId: "fried-rice", timeLeft: 60, duration: 60 }],
      items: [makeItemSnap(3, { t: "held", slot: 1 }, { state: "chopped" })],
    }),
  });
  runtime = new MatchRuntime({
    start,
    ...(over.level === undefined ? {} : { level: over.level }),
    myUserId: USER.id,
    sampler: new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS }),
    send: (m) => sent.push(m),
    isConnected: () => true,
    requestResync: () => undefined,
    nowMs: () => now,
  });
  useRuntimeHolder.setState({ runtime, generation: 1 });
  return runtime;
}

function hook(): KcDebug {
  const target: { __kcDebug?: KcDebug } = {};
  installDebugHook(target, { MODE: "test" });
  expect(target.__kcDebug).toBeDefined();
  return target.__kcDebug!;
}

beforeEach(() => {
  sent.length = 0;
  now = 5000;
  vi.spyOn(audioEngine, "playEvent").mockImplementation(() => undefined);
  useMatchHud.getState().reset();
  useRuntimeHolder.setState({ runtime: null, generation: 0 });
  useSession.setState({ status: "authenticated", user: USER, notice: null });
  useRoom.setState({ room: null, status: "connected", closedNotice: null, roomKnown: true });
});

afterEach(() => {
  runtime?.dispose();
  runtime = null;
  useRuntimeHolder.setState({ runtime: null, generation: 0 });
  useSession.setState({ status: "checking", user: null, notice: null });
});

describe("isDebugEnabled / installDebugHook", () => {
  it("is off in production and on in test mode or with VITE_KC_DEBUG=1", () => {
    expect(isDebugEnabled({ MODE: "production" })).toBe(false);
    expect(isDebugEnabled({ MODE: "development" })).toBe(false);
    expect(isDebugEnabled({ MODE: "test" })).toBe(true);
    expect(isDebugEnabled({ MODE: "production", VITE_KC_DEBUG: "1" })).toBe(true);
    expect(isDebugEnabled({ MODE: "production", VITE_KC_DEBUG: "0" })).toBe(false);
  });

  it("installs nothing in production", () => {
    const target: { __kcDebug?: KcDebug } = {};
    installDebugHook(target, { MODE: "production" });
    expect(target.__kcDebug).toBeUndefined();
  });

  it("installs the hook for VITE_KC_DEBUG=1", () => {
    const target: { __kcDebug?: KcDebug } = {};
    installDebugHook(target, { MODE: "production", VITE_KC_DEBUG: "1" });
    expect(target.__kcDebug?.version).toBe(1);
  });
});

describe("KcDebug getters", () => {
  it("reads the session, the connection, the room and the route", () => {
    const d = hook();
    expect(d.session()).toEqual({
      userId: USER.id,
      username: "chef_one",
      displayName: "Chef One",
    });
    expect(d.connection()).toBe("connected");
    expect(d.room()).toBeNull();
    expect(d.route()).toBe(window.location.pathname);
  });

  it("returns null from match() without a runtime, and empty events and stats", () => {
    const d = hook();
    expect(d.match()).toBeNull();
    expect(d.events()).toEqual([]);
    expect(d.stats()).toEqual({
      snapshots: 0,
      corrections: { smoothed: 0, snapped: 0 },
      inputsSent: 0,
    });
  });

  it("describes the match in tiles and facing bytes", () => {
    startRuntime();
    const m = hook().match()!;
    expect(m.matchId).toBe(TEST_MATCH_ID);
    expect(m.levelId).toBe("starter-kitchen");
    expect(m.mySlot).toBe(0);
    expect(m.phase).toBe("countdown");
    expect(m.tick).toBe(0);
    expect(m.orders).toEqual([{ id: 7, recipeId: "fried-rice", timeLeft: 60 }]);
    expect(m.players).toEqual([
      { slot: 0, x: 1.5, y: 2.5, facing: 0, heldItemId: null, connected: true },
      { slot: 1, x: 2.5, y: 2.5, facing: 0, heldItemId: 3, connected: true },
    ]);
    expect(m.items).toEqual([
      {
        id: 3,
        def: "tomato",
        state: "chopped",
        method: null,
        progress: 0,
        loc: { t: "held", slot: 1 },
      },
    ]);
    expect(m.stations.length).toBeGreaterThan(0);
    expect(m.me).toMatchObject({ x: 1.5, y: 2.5, facing: 0, seq: 0, ack: 0, pending: 0 });
    expect(m.target).toBeNull();
    expect(m.prompt).toEqual({ e: null, space: null });
  });

  it("reports the target and the prompt from the target store (e is null for a reject)", () => {
    startRuntime();
    useTargetStore.getState().set({
      target: { kind: "station", stationId: 4 },
      interact: { kind: "takeFromCrate" },
      prep: "chop",
      subject: "pork",
    });
    let m = hook().match()!;
    expect(m.target).toEqual({ kind: "station", stationId: 4 });
    expect(m.prompt).toEqual({ e: "takeFromCrate", space: "chop" });
    expect(Object.isFrozen(m.target)).toBe(true);

    useTargetStore.getState().set({
      target: { kind: "floorItem", itemId: 9 },
      interact: { kind: "reject", reason: "occupied" },
      prep: null,
      subject: null,
    });
    m = hook().match()!;
    expect(m.target).toEqual({ kind: "floorItem", itemId: 9 });
    expect(m.prompt).toEqual({ e: null, space: null });
    useTargetStore.getState().set(null);
  });

  it("returns deep-frozen copies: mutation throws and leaves the runtime unchanged", () => {
    const rt = startRuntime();
    const m = hook().match()!;
    expect(() => {
      (m as { score: number }).score = 999;
    }).toThrow(TypeError);
    expect(() => {
      (m.players[0] as { x: number }).x = 50;
    }).toThrow(TypeError);
    expect(() => {
      (m.items[0]!.loc as { slot: number }).slot = 0;
    }).toThrow(TypeError);
    expect(rt.view.players.get(0)?.x).toBe(1.5);
    expect(rt.view.items.get(3)?.loc).toEqual({ t: "held", slot: 1 });
  });

  it("me.seq grows as messages are sent", () => {
    const rt = startRuntime();
    const d = hook();
    now += 50;
    rt.onSnapshot(makeDelta(181, { players: [makePlayerSnap(0), makePlayerSnap(1)] }));
    for (let i = 0; i < 5; i++) {
      now += 16.667;
      rt.frame(now);
    }
    expect(sent).toHaveLength(5);
    expect(d.match()!.me.seq).toBe(5);
    expect(d.match()!.me.pending).toBe(5);
    expect(d.stats().inputsSent).toBe(5);
  });

  it("reads the result, the saved flag for my user and the event log", () => {
    const rt = startRuntime();
    const d = hook();
    rt.onEvents([{ e: "orderNew", id: 7, recipeId: "fried-rice" }]);
    expect(d.events()).toEqual([
      { index: 0, event: { e: "orderNew", id: 7, recipeId: "fried-rice" } },
    ]);
    expect(d.events(1)).toEqual([]);
    expect(d.saved()).toBeNull();
    useMatchHud.getState().set({
      saved: { matchId: TEST_MATCH_ID, personalBests: { [USER.id]: true }, openedStages: [] },
    });
    expect(d.saved()).toEqual({ matchId: TEST_MATCH_ID, personalBest: true });
    expect(d.result()).toBeNull();
  });
});

describe("KcDebug env", () => {
  // floating-restaurant: extended 600 ticks from 181, retracted 480 from 781.
  it("is null without a gangplank on the level", () => {
    startRuntime();
    expect(hook().match()!.env).toEqual({
      gangplank: null,
      walkers: [],
      cars: [],
      planks: [],
      floorFires: [],
      out: false,
    });
  });

  it("reads the gangplank phase at the tick the scene draws", () => {
    startRuntime({
      levelId: "floating-restaurant",
      tick: 600,
      env: [{ id: "gangplank", phase: 0, since: 181 }],
    });
    expect(hook().match()!.env).toMatchObject({ gangplank: "extended" });
    runtime!.dispose();
    startRuntime({
      levelId: "floating-restaurant",
      tick: 800,
      env: [{ id: "gangplank", phase: 1, since: 781 }],
    });
    expect(hook().match()!.env).toMatchObject({ gangplank: "retracted" });
  });
});

describe("KcDebug env of the new mechanics", () => {
  const SINCE = 181;

  it("lists the walkers and the cars at the tick of the prediction", () => {
    const rt = startRuntime({
      level: LEVEL_STREET,
      tick: 600,
      env: [
        { id: "walkers", phase: 0, since: SINCE },
        { id: "cars", phase: 0, since: SINCE },
      ],
    });
    now += 50.1;
    rt.frame(now); // three steps on: tick 603
    const { env } = hook().match()!;
    const walked = ((603 - 301) * 1.4) / 60; // the first shopper, along row 3
    expect(env.walkers).toHaveLength(3); // with the next shopper, at the gate, and the porter
    expect(env.walkers[0]!.x).toBeCloseTo(0.5 + walked, 9);
    expect(env.walkers[0]!.y).toBeCloseTo(3.5, 9);
    expect(env.cars).toHaveLength(1);
    expect(env.cars[0]!.x).toBeCloseTo(-2 + ((603 - 541) * 7) / 60, 9);
    expect(env.cars[0]!.y).toBe(6.5);
    expect(env.planks).toEqual([]);
  });

  it("says of each plank whether it joins two baskets", () => {
    const env = [{ id: "turning-planks", phase: 0, since: SINCE }];
    startRuntime({ level: LEVEL_BALLOONS, tick: 300, env });
    expect(hook().match()!.env.planks).toEqual([true, true]);
    runtime!.dispose();
    startRuntime({ level: LEVEL_BALLOONS, tick: 500, env });
    expect(hook().match()!.env.planks).toEqual([false, false]);
  });

  it("names the burning tiles and says whether my chef is out", () => {
    const rt = startRuntime({
      level: LEVEL_QUIET_VOLCANO,
      tick: 300,
      env: [{ id: "eruption", phase: 0, since: SINCE, fires: [[7, 2, 0]] }],
    });
    expect(hook().match()!.env).toMatchObject({ floorFires: ["7,2"], out: false });
    const flags = PLAYER_FLAG.connected | PLAYER_FLAG.out;
    rt.onSnapshot(makeDelta(303, { players: [makePlayerSnap(0, { flags }), makePlayerSnap(1)] }));
    expect(hook().match()!.env.out).toBe(true);
  });
});

describe("KcDebug graphics", () => {
  afterEach(() => {
    setActiveGraphics(null);
    reportBlockouts("test", 0);
  });

  it("reports whether any placeholder model is in the scene", () => {
    const d = hook();
    expect(d.graphics().scene).toEqual({ blockout: false });
    reportBlockouts("test", 2);
    expect(d.graphics().scene).toEqual({ blockout: true });
    reportBlockouts("test", 0);
    expect(d.graphics().scene).toEqual({ blockout: false });
  });

  it("reports whether the shaders were warmed up and reduced motion is on", () => {
    const d = hook();
    reportWarmup(true);
    reportReducedMotion(true);
    setProgramCounter(() => 7);
    expect(d.graphics().render).toEqual({
      warmedUp: true,
      reducedMotion: true,
      programs: 7,
      failed: 0,
    });
    reportFailedPrograms(2);
    expect(d.graphics().render.failed).toBe(2);
    reportFailedPrograms(0);
    setProgramCounter(null);
    reportWarmup(false);
    reportReducedMotion(null);
    expect(d.graphics().render).toEqual({
      warmedUp: false,
      reducedMotion: false,
      programs: 0,
      failed: 0,
    });
  });

  it("reports the quality setting, and the active canvas settings while a canvas is up", () => {
    const d = hook();
    expect(d.graphics()).toEqual({
      quality: useSettings.getState().value.graphics.quality,
      canvas: null,
      scene: { blockout: false },
      render: { warmedUp: false, reducedMotion: false, programs: 0, failed: 0 },
    });
    setActiveGraphics({ quality: "low", antialias: false, shadows: false, maxPixelRatio: 1 });
    expect(d.graphics().canvas).toEqual({
      quality: "low",
      antialias: false,
      shadows: false,
      maxPixelRatio: 1,
    });
    expect(Object.isFrozen(d.graphics().canvas)).toBe(true);
  });
});
