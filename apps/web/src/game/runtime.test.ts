import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InputMsg, MatchResult, PlayerSnap, Snapshot } from "../net/protocol";
import { PLAYER_FLAG } from "../net/protocol";
import { useMatchHud } from "../state/matchHud";
import { audioEngine } from "./audioBridge";
import { DEFAULT_BINDINGS } from "./bindings";
import { InputSampler } from "./inputSampler";
import { MAX_STEPS_PER_FRAME, MatchRuntime } from "./runtime";
import {
  TEST_MATCH_ID,
  TEST_USER_IDS,
  makeDelta,
  makeItemSnap,
  makeKeyframe,
  makeMatchStart,
  makePlayerSnap,
} from "./testing/snapshots";

const STARTS_AT = 181;
const FRAME_MS = 16.667;

const level = loadLevel(getLevel("starter-kitchen"), 2);
/** Both chefs on their spawn tiles (open floor), in centi-tiles. */
function spawnSnap(slot: number, over: Partial<PlayerSnap> = {}): PlayerSnap {
  const spawn = level.spawns[slot]!;
  return makePlayerSnap(slot, { x: spawn.x * 100 + 50, y: spawn.y * 100 + 50, ...over });
}
function players(over0: Partial<PlayerSnap> = {}, over1: Partial<PlayerSnap> = {}): PlayerSnap[] {
  return [spawnSnap(0, over0), spawnSnap(1, over1)];
}

const RESULT: MatchResult = {
  matchId: TEST_MATCH_ID,
  levelId: "starter-kitchen",
  playerCount: 2,
  score: 120,
  stars: 2,
  starThresholds: [40, 100, 160],
  ordersCompleted: 3,
  ordersFailed: 0,
  tipsTotal: 12,
  bestCombo: 2,
  players: [],
};

interface Setup {
  rt: MatchRuntime;
  sent: InputMsg[];
  sampler: InputSampler;
  requestResync: ReturnType<typeof vi.fn<() => void>>;
  now: { t: number };
  setConnected(c: boolean): void;
  /** A snapshot arriving at `now.t`. */
  snap(s: Snapshot): void;
  /** Frames every FRAME_MS for `count` frames, starting one frame after now. */
  frames(count: number): void;
  play(): void;
}

function setup(opts: { keyframe?: Snapshot; myUserId?: string; levelId?: string } = {}): Setup {
  const start = makeMatchStart({
    ...(opts.levelId === undefined ? {} : { levelId: opts.levelId }),
    startsAtTick: STARTS_AT,
    keyframe:
      opts.keyframe ??
      makeKeyframe(0, {
        timeLeft: getLevel("starter-kitchen").durationSeconds,
        players: players(),
      }),
  });
  const now = { t: 10_000 };
  const sent: InputMsg[] = [];
  let connected = true;
  const requestResync = vi.fn<() => void>();
  const sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
  const rt = new MatchRuntime({
    start,
    myUserId: opts.myUserId ?? TEST_USER_IDS[0],
    sampler,
    send: (m) => sent.push(m),
    isConnected: () => connected,
    requestResync,
    nowMs: () => now.t,
  });
  samplers.push(sampler);
  runtimes.push(rt);
  const s: Setup = {
    rt,
    sent,
    sampler,
    requestResync,
    now,
    setConnected: (c) => {
      connected = c;
    },
    snap: (snapshot) => rt.onSnapshot(snapshot),
    frames: (count) => {
      for (let i = 0; i < count; i++) {
        now.t += FRAME_MS;
        rt.frame(now.t);
      }
    },
    play: () => {
      now.t += 50;
      rt.onSnapshot(makeDelta(STARTS_AT, { players: players() }));
    },
  };
  return s;
}

const samplers: InputSampler[] = [];
const runtimes: MatchRuntime[] = [];

beforeEach(() => {
  useMatchHud.getState().reset();
  // The engine is locked in tests, so these are no-ops anyway; the spies record the calls.
  vi.spyOn(audioEngine, "playEvent").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "play").mockReturnValue(true);
  vi.spyOn(audioEngine, "startMusic").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "stopMusic").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "setMusicTempo").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "startLoop").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "stopLoop").mockImplementation(() => undefined);
});

afterEach(() => {
  for (const s of samplers.splice(0)) s.detach();
  for (const r of runtimes.splice(0)) r.dispose();
});

describe("MatchRuntime: construction", () => {
  it("builds the level, finds my slot and starts in countdown", () => {
    const { rt } = setup({ myUserId: TEST_USER_IDS[1] });
    expect(rt.mySlot).toBe(1);
    expect(rt.level.def.id).toBe("starter-kitchen");
    expect(rt.phase).toBe("countdown");
    expect(rt.predictor).not.toBeNull();
    expect(useMatchHud.getState().phase).toBe("countdown");
    expect(useMatchHud.getState().timerSeconds).toBe(getLevel("starter-kitchen").durationSeconds);
  });

  it("predicts nothing and sends nothing for a user without a slot", () => {
    const s = setup({ myUserId: "00000000-0000-4000-8000-0000000000ff" });
    expect(s.rt.mySlot).toBe(-1);
    expect(s.rt.predictor).toBeNull();
    s.play();
    s.frames(10);
    expect(s.sent).toEqual([]);
    expect(s.rt.frame(s.now.t).chefs.every((c) => !c.isLocal)).toBe(true);
  });

  it("plays at once and starts the music on a rejoin mid-match", () => {
    const s = setup({
      keyframe: makeKeyframe(4000, { ack: 900, timeLeft: 25, players: players() }),
    });
    expect(s.rt.phase).toBe("playing");
    expect(audioEngine.setMusicTempo).toHaveBeenCalledWith("final");
    expect(audioEngine.startMusic).toHaveBeenCalledTimes(1);
    s.frames(3);
    expect(s.sent.map((m) => m.seq)).toEqual([901, 902, 903]);
    // The final tempo was set by the late join; the deriver does not set it again.
    const finals = vi.mocked(audioEngine.setMusicTempo).mock.calls.filter(([t]) => t === "final");
    expect(finals).toHaveLength(1);
  });
});

describe("MatchRuntime: dispose", () => {
  it("removes the focus-loss listener", () => {
    const s = setup();
    s.sampler.attach();
    s.play();
    s.rt.frame(s.now.t);
    s.rt.dispose();
    window.dispatchEvent(new Event("blur"));
    expect(s.sent).toEqual([]);
  });

  it("stops the derived loops that were running", () => {
    const s = setup();
    s.play();
    s.snap(
      makeDelta(STARTS_AT + 3, {
        players: players({}, { flags: PLAYER_FLAG.connected | PLAYER_FLAG.spraying }),
      }),
    );
    s.frames(1);
    expect(audioEngine.startLoop).toHaveBeenCalledWith("extinguisher", "spray:1");
    s.rt.dispose();
    expect(audioEngine.stopLoop).toHaveBeenCalledWith("spray:1");
  });

  it("ignores every later call: no sends, no HUD writes, no listener calls", () => {
    const s = setup();
    s.play();
    s.frames(5);
    const onApplied = vi.fn();
    const onEvents = vi.fn();
    s.rt.subscribe({ onApplied, onEvents });
    s.rt.dispose();
    const set = vi.spyOn(useMatchHud.getState(), "set");
    const sentBefore = s.sent.length;
    s.snap(makeDelta(STARTS_AT + 3, { players: players(), score: 70 }));
    s.rt.onEvents([{ e: "countdown", n: 0 }]);
    s.frames(60);
    s.rt.onConnectionChange(false);
    s.rt.onEnd(RESULT);
    expect(s.sent).toHaveLength(sentBefore);
    expect(set).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(onEvents).not.toHaveBeenCalled();
    expect(s.rt.view.score).toBe(0);
  });

  it("is idempotent", () => {
    const s = setup();
    s.play();
    s.snap(
      makeDelta(STARTS_AT + 3, {
        players: players({}, { flags: PLAYER_FLAG.connected | PLAYER_FLAG.spraying }),
      }),
    );
    s.frames(1);
    s.rt.dispose();
    s.rt.dispose();
    expect(
      vi.mocked(audioEngine.stopLoop).mock.calls.filter(([k]) => k === "spray:1"),
    ).toHaveLength(1);
  });
});

describe("MatchRuntime: sending inputs", () => {
  it("sends nothing during the countdown", () => {
    const s = setup();
    s.frames(60);
    expect(s.sent).toEqual([]);
  });

  it("sends exactly one message per fixed step with consecutive seq once playing", () => {
    const s = setup();
    s.play();
    expect(s.rt.phase).toBe("playing");
    expect(useMatchHud.getState().phase).toBe("playing");
    s.frames(60);
    expect(s.sent).toHaveLength(60);
    expect(s.sent.map((m) => m.seq)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    expect(s.rt.stats().inputsSent).toBe(60);
  });

  it("caps the steps of one frame after a stall and drops the rest", () => {
    const s = setup();
    s.play();
    s.rt.frame(s.now.t);
    const before = s.sent.length;
    s.rt.frame(s.now.t + 1000);
    expect(s.sent.length - before).toBe(MAX_STEPS_PER_FRAME);
    s.rt.frame(s.now.t + 1000 + FRAME_MS);
    expect(s.sent.length - before).toBe(MAX_STEPS_PER_FRAME + 1);
  });

  it("starts seq at the keyframe's ack + 1", () => {
    const s = setup({ keyframe: makeKeyframe(0, { ack: 41, players: players() }) });
    s.play();
    s.frames(1);
    expect(s.sent[0]?.seq).toBe(42);
  });

  it("sends nothing while disconnected, shows lost, and stays silent after the reconnect", () => {
    const s = setup();
    s.play();
    s.setConnected(false);
    s.rt.onConnectionChange(false);
    expect(useMatchHud.getState().connection).toBe("lost");
    s.frames(30);
    expect(s.sent).toEqual([]);
    // The rejoin's match:start builds a new runtime; this one must not send old seqs meanwhile.
    s.setConnected(true);
    s.rt.onConnectionChange(true);
    s.frames(30);
    expect(s.sent).toEqual([]);
  });

  it("sends one zero input at once when the window loses focus while playing", () => {
    const s = setup();
    s.sampler.attach();
    s.play();
    s.rt.frame(s.now.t);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
    window.dispatchEvent(new Event("blur"));
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]).toMatchObject({ seq: 1, mx: 0, my: 0, prep: false });
  });

  it("does not send on focus loss during the countdown", () => {
    const s = setup();
    s.sampler.attach();
    window.dispatchEvent(new Event("blur"));
    expect(s.sent).toEqual([]);
  });

  it("keeps sending every tick while suspended for the overlay, all zero", () => {
    const s = setup();
    s.sampler.attach();
    s.play();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
    s.frames(1);
    expect(s.sent[0]?.mx).toBe(1);
    s.sampler.suspend("overlay");
    s.frames(10);
    expect(s.sent).toHaveLength(11);
    for (const m of s.sent.slice(1)) expect(m).toEqual({ seq: m.seq, mx: 0, my: 0, prep: false });
  });

  it("stops sending at the end of the match, stores the result and stops the music", () => {
    const s = setup();
    s.play();
    s.frames(10);
    s.rt.onEnd(RESULT);
    expect(s.rt.phase).toBe("ended");
    s.frames(30);
    expect(s.sent).toHaveLength(10);
    expect(useMatchHud.getState().phase).toBe("ended");
    expect(useMatchHud.getState().result).toEqual(RESULT);
    expect(audioEngine.stopMusic).toHaveBeenCalledTimes(1);
  });
});

describe("MatchRuntime: snapshots", () => {
  it("shows lagging after 600 ms without a snapshot and good on the next one", () => {
    const s = setup();
    s.play();
    s.frames(36); // 600 ms
    expect(useMatchHud.getState().connection).toBe("lagging");
    s.snap(makeDelta(STARTS_AT + 3, { players: players() }));
    expect(useMatchHud.getState().connection).toBe("good");
  });

  it("writes nothing to the HUD for a snapshot that changes only an item's progress", () => {
    const s = setup({
      keyframe: makeKeyframe(0, {
        players: players(),
        timeLeft: 180,
        items: [makeItemSnap(1, { t: "floor", x: 350, y: 350 }, { progress: 10 })],
      }),
    });
    s.snap(makeDelta(3, { players: players(), timeLeft: 180 }));
    const set = vi.spyOn(useMatchHud.getState(), "set");
    s.snap(
      makeDelta(6, {
        players: players(),
        timeLeft: 180,
        items: [makeItemSnap(1, { t: "floor", x: 350, y: 350 }, { progress: 40 })],
      }),
    );
    expect(set).not.toHaveBeenCalled();
    s.snap(makeDelta(9, { players: players(), timeLeft: 180, score: 50 }));
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({ score: 50 });
  });

  it("writes the orders and the rounded-up timer when they change", () => {
    const s = setup({ keyframe: makeKeyframe(0, { players: players(), timeLeft: 180 }) });
    s.snap(
      makeDelta(3, {
        players: players(),
        timeLeft: 179.9,
        orders: [{ id: 1, recipeId: "fried-rice", timeLeft: 60, duration: 60 }],
      }),
    );
    expect(useMatchHud.getState().timerSeconds).toBe(180);
    expect(useMatchHud.getState().orders.map((o) => o.recipeId)).toEqual(["fried-rice"]);
    s.snap(makeDelta(6, { players: players(), timeLeft: 179 }));
    expect(useMatchHud.getState().timerSeconds).toBe(179);
  });

  it("asks for a resync at most once per second for inconsistent snapshots", () => {
    const s = setup();
    const heldByAbsent = [makeItemSnap(9, { t: "held", slot: 3 })];
    for (const tick of [3, 6, 9]) {
      s.now.t += 100;
      s.snap(makeDelta(tick, { players: players(), items: heldByAbsent }));
    }
    expect(s.requestResync).toHaveBeenCalledTimes(1);
    s.now.t += 1000;
    s.snap(makeDelta(12, { players: players(), items: heldByAbsent }));
    expect(s.requestResync).toHaveBeenCalledTimes(2);
  });

  it("drops a snapshot that fails the schema and asks for a resync", () => {
    const s = setup();
    const bad = { ...makeDelta(3, { players: players() }), combo: 9 };
    s.snap(bad);
    expect(s.requestResync).toHaveBeenCalledTimes(1);
    expect(s.rt.view.tick).toBe(0);
    expect(s.rt.stats().snapshots).toBe(0);
  });

  it("drops a snapshot whose tick does not increase", () => {
    const s = setup();
    s.snap(makeDelta(6, { players: players(), score: 10 }));
    s.snap(makeDelta(3, { players: players(), score: 99 }));
    s.snap(makeDelta(6, { players: players(), score: 99 }));
    s.snap(makeKeyframe(3, { players: players(), score: 99 }));
    expect(s.rt.view.score).toBe(10);
    expect(s.rt.stats().snapshots).toBe(1);
    // A keyframe for the same tick (a resync answer) is applied.
    s.snap(makeKeyframe(6, { players: players(), score: 11 }));
    expect(s.rt.view.score).toBe(11);
  });

  it("counts blended and snapped corrections of the local chef", () => {
    const s = setup();
    s.play();
    s.frames(3);
    const ack = s.sent.at(-1)!.seq;
    const spawn = spawnSnap(0);
    s.snap(makeDelta(STARTS_AT + 3, { ack, players: players({ x: spawn.x + 50 }) }));
    expect(s.rt.stats().corrections).toEqual({ smoothed: 1, snapped: 0 });
    s.snap(makeDelta(STARTS_AT + 6, { ack, players: players({ x: spawn.x + 300 }) }));
    expect(s.rt.stats().corrections).toEqual({ smoothed: 1, snapped: 1 });
    // Matching the prediction: no correction.
    s.snap(makeDelta(STARTS_AT + 9, { ack, players: players({ x: spawn.x + 300 }) }));
    expect(s.rt.stats().corrections).toEqual({ smoothed: 1, snapped: 1 });
  });

  it("predicts with the environment of the snapshots: a chef on the plank is moved off at the retract tick", () => {
    const plank = loadLevel(getLevel("floating-restaurant"), 2).dynamicTiles[0]!.pos;
    const own = makePlayerSnap(0, { x: plank.x * 100 + 50, y: plank.y * 100 + 50 });
    const extended = [{ id: "gangplank", phase: 0, since: STARTS_AT }]; // retracts at 781
    const s = setup({
      levelId: "floating-restaurant",
      keyframe: makeKeyframe(0, {
        players: [own, makePlayerSnap(1, { x: 150, y: 150 })],
        env: extended,
      }),
    });
    // A delta without env keeps the env of the keyframe.
    s.snap(makeDelta(780, { players: [own, makePlayerSnap(1, { x: 150, y: 150 })] }));
    s.frames(1); // the input processed at tick 781: the plank has just retracted
    expect(Math.floor(s.rt.predictor!.current.x)).toBeLessThan(plank.x);
  });

  it("keeps playing when the server sends an environment snapshot the client cannot read", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = setup({
      levelId: "floating-restaurant",
      keyframe: makeKeyframe(0, {
        players: [makePlayerSnap(0, { x: 250, y: 250 }), makePlayerSnap(1, { x: 150, y: 150 })],
        env: [{ id: "tide", phase: 0, since: 0 }],
      }),
    });
    s.snap(makeDelta(STARTS_AT, { players: [makePlayerSnap(0, { x: 250, y: 250 })] }));
    expect(() => s.frames(5)).not.toThrow();
    expect(s.sent.length).toBeGreaterThan(0);
    warn.mockRestore();
  });

  it("notifies listeners of applied snapshots and events until unsubscribed", () => {
    const s = setup();
    const onApplied = vi.fn();
    const onEvents = vi.fn();
    const off = s.rt.subscribe({ onApplied, onEvents });
    s.snap(makeDelta(3, { players: players() }));
    s.rt.onEvents([{ e: "orderNew", id: 1, recipeId: "fried-rice" }]);
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(onEvents).toHaveBeenCalledTimes(1);
    off();
    s.snap(makeDelta(6, { players: players() }));
    expect(onApplied).toHaveBeenCalledTimes(1);
  });
});

describe("MatchRuntime: events and sound", () => {
  it("shows the countdown, starts the music once at GO and clears COOK! after 800 ms", () => {
    const s = setup();
    s.rt.onEvents([{ e: "countdown", n: 3 }]);
    expect(useMatchHud.getState().countdown).toBe(3);
    s.rt.onEvents([{ e: "countdown", n: 0 }]);
    s.rt.onEvents([{ e: "countdown", n: 0 }]);
    expect(useMatchHud.getState().countdown).toBe(0);
    expect(audioEngine.startMusic).toHaveBeenCalledTimes(1);
    expect(audioEngine.setMusicTempo).toHaveBeenCalledWith("normal");
    expect(audioEngine.playEvent).toHaveBeenCalledWith({ e: "countdown", n: 0 }, { localSlot: 0 });
    s.frames(30); // 500 ms
    expect(useMatchHud.getState().countdown).toBe(0);
    s.frames(20); // 833 ms
    expect(useMatchHud.getState().countdown).toBeNull();
  });

  it("keeps the last 200 events with growing indexes", () => {
    const s = setup();
    for (let i = 0; i < 250; i++) s.rt.onEvents([{ e: "orderNew", id: i, recipeId: "fried-rice" }]);
    const log = s.rt.eventLog();
    expect(log).toHaveLength(200);
    expect(log[0]?.index).toBe(50);
    expect(s.rt.eventLog(245).map((e) => e.index)).toEqual([245, 246, 247, 248, 249]);
  });

  it("plays another chef's footsteps at gain 0.4 and runs the spray loop with the flag", () => {
    const s = setup();
    s.play();
    s.snap(
      makeDelta(STARTS_AT + 3, {
        players: players(
          {},
          { flags: PLAYER_FLAG.connected | PLAYER_FLAG.moving | PLAYER_FLAG.spraying },
        ),
      }),
    );
    s.frames(1);
    expect(audioEngine.play).toHaveBeenCalledWith("footstep", { gain: 0.4 });
    expect(audioEngine.startLoop).toHaveBeenCalledWith("extinguisher", "spray:1");
    s.rt.onEnd(RESULT);
    expect(audioEngine.stopLoop).toHaveBeenCalledWith("spray:1");
  });

  it("switches to the final tempo when 30 s are left", () => {
    const s = setup();
    s.play();
    s.snap(makeDelta(STARTS_AT + 3, { players: players(), timeLeft: 30 }));
    s.frames(1);
    expect(audioEngine.setMusicTempo).toHaveBeenCalledWith("final");
  });
});

describe("MatchRuntime: render frame", () => {
  it("draws my predicted chef and the other chef interpolated in the past", () => {
    const s = setup();
    s.sampler.attach();
    s.play();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
    s.frames(30);
    const spawn1 = spawnSnap(1);
    // The other chef moves 1 tile over 3 snapshots.
    for (let i = 1; i <= 3; i++) {
      s.now.t += 50;
      s.snap(makeDelta(STARTS_AT + i * 3, { players: players({}, { x: spawn1.x + i * 33 }) }));
    }
    const f = s.rt.frame(s.now.t);
    expect(f.chefs.map((c) => c.slot)).toEqual([0, 1]);
    const [me, other] = f.chefs;
    expect(me?.isLocal).toBe(true);
    expect(other?.isLocal).toBe(false);
    // My chef walked right (predicted), from the spawn centre.
    expect(me!.x).toBeGreaterThan(level.spawns[0]!.x + 0.5 + 0.5);
    // The other chef is drawn behind its newest position (100 ms in the past), not past it.
    expect(other!.x).toBeLessThanOrEqual(spawn1.x / 100 + 0.99 + 1e-9);
    expect(f.renderTick).toBeCloseTo(f.serverTick - 6, 6);
    expect(f.flying.size).toBe(0);
  });

  it("reuses the same frame object and measures speed", () => {
    const s = setup();
    s.sampler.attach();
    s.play();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
    s.now.t += FRAME_MS;
    const a = s.rt.frame(s.now.t);
    s.now.t += FRAME_MS * 30;
    const b = s.rt.frame(s.now.t);
    expect(b).toBe(a);
    expect(b.chefs[0]?.speed).toBeGreaterThan(1);
  });

  it("does not slide a knocked-out chef to a spawn close by, nor away from it, nor measure the jump", () => {
    const s = setup();
    s.play();
    const spawn1 = spawnSnap(1);
    const OUT = PLAYER_FLAG.connected | PLAYER_FLAG.out;
    const places: { x: number; flags: number }[] = [
      { x: spawn1.x + 100, flags: PLAYER_FLAG.connected },
      { x: spawn1.x, flags: OUT },
      { x: spawn1.x - 80, flags: PLAYER_FLAG.connected },
    ];
    const seen = new Set<number>();
    let fastestOut = 0;
    for (let i = 0; i < 30; i++) {
      const place = places[Math.floor(i / 10)]!;
      s.snap(makeDelta(STARTS_AT + 3 * (i + 1), { players: players({}, place) }));
      for (let k = 0; k < 3; k++) {
        s.now.t += FRAME_MS;
        const other = s.rt.frame(s.now.t).chefs[1]!;
        if (i < 5) continue; // its way from the first place to the road
        seen.add(Math.round(other.x * 100 - spawn1.x));
        if ((other.flags & PLAYER_FLAG.out) !== 0) fastestOut = Math.max(fastestOut, other.speed);
      }
    }
    expect([...seen]).toEqual([100, 0, -80]);
    expect(fastestOut).toBe(0);
  });

  it("gives the tick of my drawn chef as the time for looks, between steps too", () => {
    const s = setup();
    s.play();
    s.frames(10);
    const tick = s.rt.predictor!.predictedTick();
    expect(tick).toBe(STARTS_AT + 10);
    const drawn = s.rt.lookTick;
    expect(drawn).toBeGreaterThan(tick - 1.001);
    expect(drawn).toBeLessThanOrEqual(tick);
    s.now.t += FRAME_MS / 2;
    s.rt.frame(s.now.t);
    expect(s.rt.lookTick - drawn).toBeCloseTo(0.5, 2);
  });

  it("gives the newest snapshot's tick as the time for looks to a user without a chef", () => {
    const s = setup({ myUserId: "00000000-0000-4000-8000-0000000000ff" });
    s.play();
    s.frames(1);
    expect(s.rt.lookTick).toBe(STARTS_AT);
  });

  it("draws a flying item along its flight", () => {
    const s = setup();
    s.play();
    s.now.t += 50;
    s.snap(
      makeDelta(STARTS_AT + 3, {
        players: players(),
        items: [makeItemSnap(5, { t: "fly", x: 300, y: 300, dx: 800, dy: 0 })],
      }),
    );
    expect(s.rt.inFlight(5)).toBe(true);
    s.frames(5); // still before the drawn time, 6 ticks in the past
    expect(s.rt.frame(s.now.t).flying.size).toBe(0);
    s.frames(2);
    expect(s.rt.frame(s.now.t).flying.get(5)).toMatchObject({ x: 3, y: 3, facing: 0 });
    // A runtime that begins while it is in the air (a rejoin) draws it at once.
    const rejoined = setup({
      keyframe: makeKeyframe(STARTS_AT + 3, {
        players: players(),
        items: [makeItemSnap(5, { t: "fly", x: 300, y: 300, dx: 800, dy: 0 })],
      }),
    });
    expect(rejoined.rt.frame(rejoined.now.t).flying.size).toBe(1);
  });
});
