import { mapEvent } from "./events";
import { createNoiseBuffers } from "./noise";
import { registeredLoops, registeredOneShots } from "./registry";
import { createRateLimiter, type RateLimiter } from "./rate-limiter";
import type {
  AudioEngine,
  AudioEngineOptions,
  EngineState,
  LoopHandle,
  LoopName,
  LoopSynth,
  NoiseBuffers,
  OneShotName,
  OneShotSynth,
  SynthParams,
  Volumes,
} from "./types";
import { createVoice, EXP_FLOOR, type VoiceControl, type VoiceSetup } from "./voice";
import { createSequencer, type Sequencer } from "./music/sequencer";
import { createVoicePool } from "./voice-pool";
import { SOUND_LEVELS } from "./synth/levels";

// ------------------------------------------------------------------ registries

/** The synth for each one-shot. Sound files add their entries here; a missing entry makes `play` return false. */
export const oneShotRegistry: Partial<Record<OneShotName, OneShotSynth>> = {
  ...registeredOneShots,
};

/** The synth for each loop. Sound files add their entries here; a missing entry makes `startLoop` a no-op. */
export const loopRegistry: Partial<Record<LoopName, LoopSynth>> = {
  ...registeredLoops,
};

// ------------------------------------------------------------------ sound table

/** Steady-state level of each loop, relative to the ding. */
const LOOP_LEVELS: Record<LoopName, number> = {
  boil: 0.3,
  fry: 0.3,
  steam: 0.22,
  grill: 0.28,
  fire: 0.45,
  extinguisher: 0.3,
  wind: 0.12,
};

/**
 * How many voices of each one-shot may sound at once. Playing one more steals the oldest live voice of
 * that name (with the normal steal fade) before the global voice pool and rate limits apply.
 */
export const ONE_SHOT_MAX_AT_ONCE: Record<OneShotName, number> = {
  footstep: 6,
  dash: 3,
  chop: 3,
  chopDone: 3,
  cookDone: 3,
  washDone: 3,
  pickup: 4,
  place: 4,
  throw: 4,
  catch: 4,
  trash: 4,
  orderNew: 3,
  serve: 2,
  success: 2,
  expired: 3,
  reject: 3,
  burnWarning: 2,
  burnt: 3,
  fireStart: 3,
  fireOut: 3,
  countdownTick: 3,
  countdownGo: 3,
  fanfare1: 3,
  fanfare2: 3,
  fanfare3: 3,
  uiClick: 2,
  uiHover: 1,
  playerLeft: 3,
  playerBack: 3,
  carHorn: 2,
  carPass: 2,
  knockout: 3,
  chefBack: 3,
  walkerStep: 2,
  plankCreak: 2,
  plankLock: 2,
  rumble: 1,
  emberLand: 3,
  hurry: 1,
};

/** Minimum gap between starts of one sound, in ms; every other sound has DEFAULT_MIN_GAP_MS. */
const MIN_GAP_MS: Partial<Record<OneShotName, number>> = {
  footstep: 60,
  chop: 80,
  pickup: 40,
  place: 40,
  throw: 40,
  catch: 40,
  trash: 40,
  uiHover: 30,
  uiClick: 30,
  burnWarning: 250,
  serve: 120,
  success: 120,
  // Two lanes warning together make one horn.
  carHorn: 200,
};
const DEFAULT_MIN_GAP_MS = 20;
/** One-shot starts allowed in any rolling second. */
const MAX_STARTS_PER_SECOND = 30;

// ------------------------------------------------------------------ engine constants

const DEFAULT_VOLUMES: Volumes = { master: 0.8, music: 0.6, sfx: 0.9 };
const VOLUME_TIME_CONSTANT_S = 0.02;
const COMPRESSOR = { threshold: -14, knee: 10, ratio: 6, attack: 0.003, release: 0.2 };

/** The gate's anti-click attack for one-shots, and the fade-in for loops. */
const ONE_SHOT_FADE_IN: VoiceSetup["fadeIn"] = { floor: 0, seconds: 0.003 };
const LOOP_FADE_IN: VoiceSetup["fadeIn"] = { floor: EXP_FLOOR, seconds: 0.06 };
/** A stolen voice fades over 15 ms and its sources stop 50 ms later. */
const STEAL_FADE_S = 0.015;
const STEAL_STOP_AFTER_S = 0.05;
/** stopLoop fades over 80 ms and stops the sources 200 ms later. */
const LOOP_FADE_OUT_S = 0.08;
const LOOP_STOP_AFTER_S = 0.2;
/** LoopHandle.tick runs every 100 ms and schedules this far ahead. */
const LOOP_TICK_MS = 100;
const LOOP_LOOKAHEAD_S = 0.2;

/** stopMusic's default fade. */
const MUSIC_FADE_MS = 600;

const DEFAULT_MAX_ONE_SHOT_VOICES = 24;
const DEFAULT_MAX_LOOP_VOICES = 10;

/** Loops whose key starts with this are low priority: the fires on the volcano's floor. */
const LOW_PRIORITY_LOOP_PREFIX = "floorfire:";
const MAX_LOW_PRIORITY_LOOPS = 2;
/** The loop under this key is never stolen. */
const PROTECTED_LOOP_KEY = "wind";

const isLowPriority = (key: string): boolean => key.startsWith(LOW_PRIORITY_LOOP_PREFIX);

// ------------------------------------------------------------------ helpers

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Clamps each volume to 0–1; a NaN keeps the previous value. */
function clampVolumes(next: Volumes, previous: Volumes): Volumes {
  const one = (v: number, prev: number) => (Number.isNaN(v) ? prev : clamp(v, 0, 1));
  return {
    master: one(next.master, previous.master),
    music: one(next.music, previous.music),
    sfx: one(next.sfx, previous.sfx),
  };
}

function rateLimitConfig(): Record<string, { minGapMs: number }> {
  const names = Object.keys(SOUND_LEVELS) as OneShotName[];
  return Object.fromEntries(
    names.map((name) => [name, { minGapMs: MIN_GAP_MS[name] ?? DEFAULT_MIN_GAP_MS }]),
  );
}

/** Everything built by unlock(). */
interface Graph {
  ctx: AudioContext;
  sfx: GainNode;
  music: GainNode;
  master: GainNode;
  compressor: DynamicsCompressorNode;
  noise: NoiseBuffers;
  limiter: RateLimiter;
}

interface OneShotEntry {
  id: string;
  name: OneShotName;
  control: VoiceControl;
}

interface LoopEntry {
  key: string;
  control: VoiceControl;
  handle: LoopHandle;
}

// ------------------------------------------------------------------ engine

export function createAudioEngine(options: AudioEngineOptions = {}): AudioEngine {
  const createContext =
    options.createContext ?? (() => new AudioContext({ latencyHint: "interactive" }));
  const now = options.now ?? (() => performance.now());
  const timer = options.timer ?? {
    // Number(): under Node a timer is an object whose primitive value is its id.
    set: (fn: () => void, ms: number) => Number(setInterval(fn, ms)),
    clear: (id: number) => clearInterval(id),
  };
  const random = options.random ?? Math.random;

  let state: EngineState = "locked";
  let volumes = clampVolumes(options.volumes ?? DEFAULT_VOLUMES, DEFAULT_VOLUMES);
  let graph: Graph | null = null;
  let pendingUnlock: Promise<void> | null = null;
  let tickTimerId: number | null = null;
  let nextVoiceId = 0;
  /** Starts so far, per sound name (SynthParams.counter). */
  const counters = new Map<string, number>();
  /** Every voice not yet cleaned up, including stolen and stopping ones. */
  const live = new Set<VoiceControl>();
  /** One-shots neither stolen nor finished, oldest first. */
  const liveOneShots = new Map<string, OneShotEntry>();
  const loops = new Map<string, LoopEntry>();
  /** The music sequencer, made at the first startMusic() once the context exists. */
  let sequencer: Sequencer | null = null;
  /** startMusic() was called and not cancelled by stopMusic(): unlock() starts it if still locked. */
  let musicWanted = false;
  let musicTempo: "normal" | "final" = "normal";
  /** Read through a function: `state` can change while an async method awaits. */
  const isDisposed = () => state === "disposed";

  const oneShotPool = createVoicePool<OneShotEntry>(
    options.maxOneShotVoices ?? DEFAULT_MAX_ONE_SHOT_VOICES,
    (entry) => {
      liveOneShots.delete(entry.id);
      entry.control.fadeOut(STEAL_FADE_S, STEAL_STOP_AFTER_S);
    },
  );

  /** Steals the oldest live voices of `name` until one more fits under its max-at-once. */
  function makeRoomFor(name: OneShotName): void {
    const same = [...liveOneShots.values()].filter((e) => e.name === name);
    const excess = same.length - ONE_SHOT_MAX_AT_ONCE[name] + 1;
    for (const entry of same.slice(0, Math.max(0, excess))) {
      oneShotPool.remove(entry.id);
      liveOneShots.delete(entry.id);
      entry.control.fadeOut(STEAL_FADE_S, STEAL_STOP_AFTER_S);
    }
  }
  /*
   * The loop pool is `loops`, in start order, and holds at most `maxLoopVoices`. Its rule:
   * - a "floorfire:" loop is low priority: at most two sound at once, and starting one never steals,
   *   so it is not started when two are live or the pool is full;
   * - any other loop, when the pool is full, steals the earliest "floorfire:" loop, or without one the
   *   earliest other loop, but never the key "wind". With nothing to steal it is not started.
   * A loop that is refused or stolen is not restarted by the engine; stopping its key does nothing.
   */
  const maxLoopVoices = options.maxLoopVoices ?? DEFAULT_MAX_LOOP_VOICES;

  /** True if a loop under `key` may start, after stealing another if the pool is full. */
  function makeRoomForLoop(key: string): boolean {
    const full = loops.size >= maxLoopVoices;
    const keys = [...loops.keys()];
    if (isLowPriority(key))
      return !full && keys.filter(isLowPriority).length < MAX_LOW_PRIORITY_LOOPS;
    if (!full) return true;
    const victim = keys.find(isLowPriority) ?? keys.find((k) => k !== PROTECTED_LOOP_KEY);
    const entry = victim === undefined ? undefined : loops.get(victim);
    if (!entry) return false;
    loops.delete(entry.key);
    entry.control.fadeOut(STEAL_FADE_S, STEAL_STOP_AFTER_S);
    return true;
  }

  function build(): Graph {
    const ctx = createContext();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = COMPRESSOR.threshold;
    compressor.knee.value = COMPRESSOR.knee;
    compressor.ratio.value = COMPRESSOR.ratio;
    compressor.attack.value = COMPRESSOR.attack;
    compressor.release.value = COMPRESSOR.release;
    const master = ctx.createGain();
    const music = ctx.createGain();
    const sfx = ctx.createGain();
    sfx.connect(master);
    music.connect(master);
    master.connect(compressor);
    compressor.connect(ctx.destination);
    const t = ctx.currentTime;
    master.gain.setValueAtTime(volumes.master ** 2, t);
    music.gain.setValueAtTime(volumes.music ** 2, t);
    sfx.gain.setValueAtTime(volumes.sfx ** 2, t);
    return {
      ctx,
      sfx,
      music,
      master,
      compressor,
      noise: createNoiseBuffers(ctx, random),
      limiter: createRateLimiter(rateLimitConfig(), MAX_STARTS_PER_SECOND, now),
    };
  }

  function synthParams(name: string, gain: number, pitch: number): SynthParams {
    const counter = counters.get(name) ?? 0;
    counters.set(name, counter + 1);
    return { random, pitch, gain, noise: (graph as Graph).noise, counter };
  }

  function newVoice(
    g: Graph,
    pan: number,
    fadeIn: VoiceSetup["fadeIn"],
    onCleanup: () => void,
    bus: "sfx" | "music" = "sfx",
  ): VoiceControl {
    const control = createVoice({
      ctx: g.ctx,
      destination: g[bus],
      pan,
      noise: g.noise,
      random,
      fadeIn,
      onCleanup: () => {
        live.delete(control);
        onCleanup();
      },
    });
    live.add(control);
    return control;
  }

  /** Runs one loop's tick; an exception is dropped so one failing loop cannot stop the others. */
  function tickLoop(entry: LoopEntry, t: number): void {
    try {
      entry.handle.tick?.(t, t + LOOP_LOOKAHEAD_S);
    } catch {
      // A broken tick only loses that loop's events for this window.
    }
  }

  function tickLoops(): void {
    if (!graph) return;
    const t = graph.ctx.currentTime;
    for (const entry of [...loops.values()]) tickLoop(entry, t);
  }

  function startMusicNow(g: Graph): void {
    sequencer ??= createSequencer({
      ctx: g.ctx,
      out: g.music,
      noise: g.noise,
      timer,
      random,
      createVoice,
    });
    sequencer.setTempo(musicTempo);
    sequencer.start();
  }

  function stopTickerIfIdle(): void {
    if (loops.size > 0 || tickTimerId === null) return;
    timer.clear(tickTimerId);
    tickTimerId = null;
  }

  const engine: AudioEngine = {
    get state() {
      return state;
    },

    unlock() {
      if (state === "disposed") return Promise.resolve();
      if (pendingUnlock) {
        // A browser may hold resume() until a later gesture: retry it from this one.
        if (graph && graph.ctx.state !== "running") graph.ctx.resume().catch(() => undefined);
        return pendingUnlock;
      }
      pendingUnlock = (async () => {
        try {
          graph ??= build();
          if (graph.ctx.state !== "running") await graph.ctx.resume();
          if (!isDisposed()) state = "running";
          if (musicWanted && !isDisposed()) startMusicNow(graph);
        } catch {
          // No audio (context creation or resume failed): stay locked; a later unlock() tries again.
        }
      })().finally(() => {
        pendingUnlock = null;
      });
      return pendingUnlock;
    },

    play(name, opts = {}) {
      if (state !== "running" || !graph) return false;
      const synth = oneShotRegistry[name];
      if (!synth) return false;
      const gain = clamp(opts.gain ?? 1, 0, 1);
      const pitch = clamp(opts.pitch ?? 1, 0.5, 2);
      const pan = clamp(opts.pan ?? 0, -1, 1);
      if (Number.isNaN(gain) || Number.isNaN(pitch) || Number.isNaN(pan)) return false;
      if (!graph.limiter.allow(name)) return false;
      makeRoomFor(name);

      const id = String(nextVoiceId++);
      const control = newVoice(graph, pan, ONE_SHOT_FADE_IN, () => {
        oneShotPool.remove(id);
        liveOneShots.delete(id);
      });
      try {
        synth(control.voice, synthParams(name, gain * SOUND_LEVELS[name], pitch));
      } catch (error) {
        control.kill();
        throw error;
      }
      control.seal();
      if (!control.cleanedUp) {
        const entry: OneShotEntry = { id, name, control };
        liveOneShots.set(id, entry);
        oneShotPool.add(id, entry);
      }
      return true;
    },

    startLoop(name, key, opts = {}) {
      if (state !== "running" || !graph || loops.has(key)) return;
      const synth = loopRegistry[name];
      if (!synth) return;
      const gain = clamp(opts.gain ?? 1, 0, 1);
      const pan = clamp(opts.pan ?? 0, -1, 1);
      if (Number.isNaN(gain) || Number.isNaN(pan)) return;
      if (!makeRoomForLoop(key)) return;

      const control = newVoice(graph, pan, LOOP_FADE_IN, () => {});
      let handle: LoopHandle;
      try {
        handle = synth(control.voice, synthParams(name, gain * LOOP_LEVELS[name], 1));
      } catch (error) {
        control.kill();
        throw error;
      }
      const entry: LoopEntry = { key, control, handle };
      loops.set(key, entry);
      tickLoop(entry, control.voice.t0);
      tickTimerId ??= timer.set(tickLoops, LOOP_TICK_MS);
    },

    stopLoop(key) {
      const entry = loops.get(key);
      if (!entry) return;
      loops.delete(key);
      entry.control.fadeOut(LOOP_FADE_OUT_S, LOOP_STOP_AFTER_S);
      stopTickerIfIdle();
    },

    stopAllLoops() {
      for (const key of [...loops.keys()]) engine.stopLoop(key);
    },

    activeLoopKeys() {
      return [...loops.keys()];
    },

    setVolumes(next) {
      volumes = clampVolumes(next, volumes);
      if (!graph || state === "disposed") return;
      const t = graph.ctx.currentTime;
      graph.master.gain.setTargetAtTime(volumes.master ** 2, t, VOLUME_TIME_CONSTANT_S);
      graph.music.gain.setTargetAtTime(volumes.music ** 2, t, VOLUME_TIME_CONSTANT_S);
      graph.sfx.gain.setTargetAtTime(volumes.sfx ** 2, t, VOLUME_TIME_CONSTANT_S);
    },

    getVolumes() {
      return { ...volumes };
    },

    startMusic() {
      if (isDisposed()) return;
      musicWanted = true;
      // Before unlock() has finished, unlock() starts it.
      if (graph && state !== "locked") startMusicNow(graph);
    },
    stopMusic(opts = {}) {
      musicWanted = false;
      const fadeMs = opts.fadeMs;
      sequencer?.stop(fadeMs !== undefined && Number.isFinite(fadeMs) ? fadeMs : MUSIC_FADE_MS);
    },
    setMusicTempo(mode) {
      if (isDisposed()) return;
      musicTempo = mode;
      sequencer?.setTempo(mode);
    },
    isMusicPlaying() {
      return sequencer?.isPlaying() ?? false;
    },
    playEvent(event, context) {
      for (const cue of mapEvent(event, context)) engine.play(cue.name, cue.options);
    },

    async suspend() {
      if (!graph || (state !== "running" && state !== "suspended")) return;
      await graph.ctx.suspend();
      if (!isDisposed()) state = "suspended";
    },

    async resume() {
      if (!graph || (state !== "running" && state !== "suspended")) return;
      await graph.ctx.resume();
      if (!isDisposed()) state = "running";
    },

    async dispose() {
      if (state === "disposed") return;
      state = "disposed";
      loops.clear();
      stopTickerIfIdle();
      musicWanted = false;
      sequencer?.dispose();
      for (const control of [...live]) control.kill();
      if (!graph) return;
      for (const node of [graph.sfx, graph.music, graph.master, graph.compressor])
        node.disconnect();
      await graph.ctx.close();
    },
  };

  return engine;
}
