import type { Voice } from "./voice";

/** Every one-shot sound. Each has a recipe in the audio plan's "Sound design". */
export type OneShotName =
  | "footstep"
  | "dash"
  | "chop"
  | "chopDone"
  | "cookDone"
  | "washDone"
  | "pickup"
  | "place"
  | "throw"
  | "catch"
  | "trash"
  | "orderNew"
  | "serve"
  | "success"
  | "expired"
  | "reject"
  | "burnWarning"
  | "burnt"
  | "fireStart"
  | "fireOut"
  | "countdownTick"
  | "countdownGo"
  | "fanfare1"
  | "fanfare2"
  | "fanfare3"
  | "uiClick"
  | "uiHover"
  | "playerLeft"
  | "playerBack";

/** Looping sounds tied to something in the world. */
export type LoopName = "boil" | "fry" | "steam" | "grill" | "fire" | "extinguisher";

export interface PlayOptions {
  /** Extra gain multiplier, 0–1. Default 1. Use about 0.5 for other chefs' sounds. */
  gain?: number;
  /** Playback-rate style pitch multiplier, 0.5–2. Default 1. Applied on top of the sound's own random variation. */
  pitch?: number;
  /** Stereo position, -1 (left) to 1 (right). Default 0. */
  pan?: number;
}

export interface LoopOptions {
  /** 0–1, default 1. */
  gain?: number;
  /** -1…1, default 0. */
  pan?: number;
}

/** Each 0–1. */
export interface Volumes {
  master: number;
  music: number;
  sfx: number;
}

export type EngineState = "locked" | "running" | "suspended" | "disposed";

export interface EventContext {
  /** The slot of the player on this computer. Events from other slots play at half gain and a different pan of 0. */
  localSlot: number;
}

/** One sound to play, as produced by mapEvent. */
export interface SoundCue {
  name: OneShotName;
  options?: PlayOptions;
}

export interface AudioEngineOptions {
  /** Builds the context. Defaults to `() => new AudioContext({ latencyHint: "interactive" })`. Tests inject a fake. */
  createContext?: () => AudioContext;
  /** Initial volumes. Default { master: 0.8, music: 0.6, sfx: 0.9 }. */
  volumes?: Volumes;
  /** Monotonic clock in ms for rate limiting. Default `() => performance.now()`. */
  now?: () => number;
  /** Repeating timer (the loop ticker, later the music scheduler). Default setInterval/clearInterval. Tests inject a manual one. */
  timer?: { set(fn: () => void, ms: number): number; clear(id: number): void };
  /** Random source in [0,1). Default Math.random. Tests inject a seeded one. */
  random?: () => number;
  /** Default 24. */
  maxOneShotVoices?: number;
  /** Default 10. */
  maxLoopVoices?: number;
}

/**
 * The engine. Music (`startMusic`, `stopMusic`, `setMusicTempo`, `isMusicPlaying`) and `playEvent`
 * join this interface in the tasks that build them.
 */
export interface AudioEngine {
  readonly state: EngineState;

  /**
   * Creates the AudioContext (if not yet created), builds the buses, noise buffers and limiter, and resumes the context.
   * Call from a user gesture (pointerdown, keydown). Idempotent: later calls just resume if suspended.
   * Until it has been called, every other method is a harmless no-op (volumes are remembered).
   */
  unlock(): Promise<void>;

  /** Plays a one-shot. Returns true if a voice started, false if skipped (locked, rate-limited, disposed). */
  play(name: OneShotName, options?: PlayOptions): boolean;

  /** Starts a loop identified by `key` (for example "station:12"). A key that is already looping is left alone. */
  startLoop(name: LoopName, key: string, options?: LoopOptions): void;
  /** Fades out (80 ms) and removes the loop with this key. Unknown keys are ignored. */
  stopLoop(key: string): void;
  stopAllLoops(): void;
  /** Keys of the loops that are currently running (for debugging and tests). */
  activeLoopKeys(): string[];

  /** Values clamped to 0–1. */
  setVolumes(volumes: Volumes): void;
  getVolumes(): Volumes;

  /** Suspends the context (tab hidden). Loops and music pause with it. */
  suspend(): Promise<void>;
  resume(): Promise<void>;

  /** Stops everything, disconnects every node, closes the context. The engine cannot be reused. */
  dispose(): Promise<void>;
}

/** The three 2-second mono noise buffers built at unlock(). */
export interface NoiseBuffers {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
}

/**
 * What a synth receives besides its voice.
 * - `gain`: the voice's peak level, `option gain × the sound's level`. Synths scale every peak by it.
 * - `pitch`: the caller's pitch multiplier (1 for loops). Synths multiply every frequency by it.
 * - `counter`: how many times this sound started before (0 for the first), for alternation such as "every 3rd chop".
 */
export interface SynthParams {
  random: () => number;
  pitch: number;
  gain: number;
  noise: NoiseBuffers;
  counter: number;
}

/** Returned by a loop synth. `tick` schedules the loop's random events in [now, until). */
export interface LoopHandle {
  tick?(now: number, until: number): void;
}

/**
 * Builds a one-shot on `voice`. It writes its envelope on `voice.out.gain` (start with a "set" to 0 or
 * 0.0001), creates nodes only through the voice, connects them to `voice.out`, and schedules a stop for
 * every source it starts. The voice cleans itself up when its last source ends.
 */
export type OneShotSynth = (voice: Voice, params: SynthParams) => void;

/**
 * Builds a loop on `voice`. The engine owns `voice.out.gain` (60 ms fade-in to 1, fade-out on stop): the
 * synth must not automate it, and scales its layers by `params.gain` instead. Its sources may run forever;
 * the engine stops them when the loop stops.
 */
export type LoopSynth = (voice: Voice, params: SynthParams) => LoopHandle;
