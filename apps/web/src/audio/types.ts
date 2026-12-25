import type { GameEvent } from "@kc/shared";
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
  | "hurry"
  | "fanfare1"
  | "fanfare2"
  | "fanfare3"
  | "uiClick"
  | "uiHover"
  | "playerLeft"
  | "playerBack"
  // Milestone 12: chapters 4 to 6.
  | "carHorn"
  | "carPass"
  | "knockout"
  | "chefBack"
  | "walkerStep"
  | "plankCreak"
  | "plankLock"
  | "rumble"
  | "emberLand";

/** Looping sounds tied to something in the world. */
export type LoopName = "boil" | "fry" | "steam" | "grill" | "fire" | "extinguisher" | "wind";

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

  /**
   * Starts a loop identified by `key` (for example "station:12"). A key that is already looping is left alone.
   * A key starting with "floorfire:" is low priority: at most two such loops sound, and one is not started
   * when the loop pool is full. Other keys steal them first. The key "wind" is never stolen.
   */
  startLoop(name: LoopName, key: string, options?: LoopOptions): void;
  /** Fades out (80 ms) and removes the loop with this key. Unknown keys are ignored. */
  stopLoop(key: string): void;
  stopAllLoops(): void;
  /** Keys of the loops that are currently running (for debugging and tests). */
  activeLoopKeys(): string[];

  /** Values clamped to 0–1. */
  setVolumes(volumes: Volumes): void;
  getVolumes(): Volumes;

  /**
   * Starts the music loop from bar 1, fading in over 400 ms. If called before unlock(), music starts as
   * soon as unlock() completes. A no-op while the music is playing.
   */
  startMusic(): void;
  /** Fades the music out over `fadeMs` (default 600) and stops the scheduler. Before unlock(), cancels a pending start. */
  stopMusic(options?: { fadeMs?: number }): void;
  /** "normal" = 108 BPM, "final" = 150 BPM (last 30 s). The change ramps over 2 s; remembered while stopped. */
  setMusicTempo(mode: "normal" | "final"): void;
  isMusicPlaying(): boolean;

  /** Maps the event to cues with `mapEvent` and plays them. (A no-op until the event mapping lands.) */
  playEvent(event: GameEvent, context: EventContext): void;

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

/**
 * Returned by a loop synth. The engine calls `tick` once at `startLoop` and then every 100 ms, each
 * time with `until = now + 0.2 s`. The windows therefore overlap: a handle must keep its own
 * next-event cursor and schedule only events from that cursor up to `until`. A tick that throws loses
 * only its own events. A tick must check `voice.ended` before building nodes.
 */
export interface LoopHandle {
  tick?(now: number, until: number): void;
}

/**
 * Builds a one-shot on `voice`. It never automates `voice.out.gain`: every envelope goes on a layer gain
 * made with `voice.gain()` (start it with a "set" to 0 or 0.0001) and connected to `voice.out`. It
 * creates nodes only through the voice and schedules a stop for every source it starts. The voice
 * cleans itself up when its last source ends.
 */
export type OneShotSynth = (voice: Voice, params: SynthParams) => void;

/**
 * Builds a loop on `voice`. Like a one-shot it never automates `voice.out.gain` and scales its layers by
 * `params.gain`; the engine's gate does the 60 ms fade-in and the fade-out on stop. Its sources may run
 * forever: the engine stops them when the loop stops.
 */
export type LoopSynth = (voice: Voice, params: SynthParams) => LoopHandle;
