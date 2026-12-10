import type { NoiseBuffers } from "./types";

/** The shortest attack `env` writes after a "set". */
export const MIN_ATTACK_S = 0.003;
/** Exponential ramps never go below this (they cannot reach 0). */
export const EXP_FLOOR = 0.0001;
/** Noise sources start at a random offset in [0, this) seconds into their 2 s buffer. */
const NOISE_MAX_OFFSET_S = 1.5;

export type EnvPoint = readonly ["set" | "lin" | "exp", number, number];

/**
 * What a synth builds a sound with. Nodes made through it are tracked: the voice stops what is still
 * playing when it is stolen or disposed, and disconnects every node when its last started source ends.
 *
 * The envelope contract: a synth NEVER automates `out.gain`. `out` is a plain summing node left at 1.
 * Every envelope goes on a layer gain the synth makes with `gain()` and connects to `out`, so several
 * recipes (a sound that reuses another's) can share one voice. After `out` comes the engine's gate,
 * which does the anti-click attack and every fade-out.
 *
 * Synths connect the nodes themselves and start and stop sources only through `start` and `stop`
 * (never `node.start()`, never `onended`).
 */
export interface Voice {
  readonly ctx: AudioContext;
  /** The voice's output: a plain summing gain at 1 that feeds the engine's gate. Never automate it. */
  readonly out: GainNode;
  /** Start time (ctx.currentTime when the voice was made). */
  readonly t0: number;
  /**
   * True once the voice is stopping (stolen, stopLoop, dispose) or cleaned up. From then on `osc`,
   * `noise`, `filter` and `gain` throw instead of creating nodes, and `start` does nothing: a loop's
   * late `tick` must check `ended` first.
   */
  readonly ended: boolean;
  osc(type: OscillatorType, freq: number): OscillatorNode;
  /** A source on the shared noise buffer; `start` begins it at a random offset. */
  noise(kind: "white" | "pink" | "brown", loop?: boolean): AudioBufferSourceNode;
  filter(type: BiquadFilterType, freq: number, q?: number): BiquadFilterNode;
  gain(value?: number): GainNode;
  start(source: AudioScheduledSourceNode, when: number): void;
  stop(source: AudioScheduledSourceNode, when: number): void;
  /**
   * Writes `[kind, value, timeSeconds]` automation points: "set" = setValueAtTime, "lin" = linear ramp,
   * "exp" = exponential ramp. A ramp right after a "set" ends at least 3 ms after it; exponential ramps
   * (and a "set" just before one) are floored at 0.0001; times never go backwards. Throws for `out.gain`.
   */
  env(param: AudioParam, points: ReadonlyArray<EnvPoint>): void;
}

/** The engine's handle on a voice. */
export interface VoiceControl {
  readonly voice: Voice;
  /** True once every node of the voice has been disconnected. */
  readonly cleanedUp: boolean;
  /** Allows clean-up: from now on the voice disconnects when no started source is still playing. */
  seal(): void;
  /** Fades the gate to 0 (setTargetAtTime, reaching ~5% after `fadeSeconds`), stops every playing source at now + `stopAfterSeconds`, and seals. */
  fadeOut(fadeSeconds: number, stopAfterSeconds: number): void;
  /** Stops every playing source now and disconnects everything at once (dispose). */
  kill(): void;
}

export interface VoiceSetup {
  ctx: AudioContext;
  /** The bus the voice's gate (or its panner) connects to. */
  destination: AudioNode;
  /** Adds a StereoPanner when not 0. */
  pan: number;
  noise: NoiseBuffers;
  random: () => number;
  /** The gate's fade-in: from `floor` at t0, linearly to 1 over `seconds`. */
  fadeIn: { floor: number; seconds: number };
  /** Called once, when the voice has disconnected its nodes. */
  onCleanup: () => void;
}

/** Writes envelope points on a param (see `Voice.env`). */
export function writeEnvelope(param: AudioParam, points: ReadonlyArray<EnvPoint>): void {
  const adjusted = points.map(([kind, value, time]) => ({ kind, value, time }));
  for (let i = 0; i < adjusted.length; i++) {
    const p = adjusted[i];
    if (!p) continue;
    const prev = adjusted[i - 1];
    if (p.kind === "exp") {
      p.value = Math.max(p.value, EXP_FLOOR);
      if (prev && prev.value < EXP_FLOOR) prev.value = EXP_FLOOR;
    }
    if (prev) {
      const earliest =
        prev.kind === "set" && p.kind !== "set" ? prev.time + MIN_ATTACK_S : prev.time;
      p.time = Math.max(p.time, earliest);
    }
  }
  for (const { kind, value, time } of adjusted) {
    if (kind === "set") param.setValueAtTime(value, time);
    else if (kind === "lin") param.linearRampToValueAtTime(value, time);
    else param.exponentialRampToValueAtTime(value, time);
  }
}

/** Freezes a param at its current value at `time`, dropping later automation. */
function holdAt(param: AudioParam, time: number): void {
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(time);
  } else {
    param.cancelScheduledValues(time);
    param.setValueAtTime(param.value, time);
  }
}

export function createVoice(setup: VoiceSetup): VoiceControl {
  const { ctx } = setup;
  const t0 = ctx.currentTime;
  const nodes: AudioNode[] = [];
  const noiseSources = new Set<AudioScheduledSourceNode>();
  /** Started sources whose `onended` has not fired yet. */
  const playing = new Set<AudioScheduledSourceNode>();
  const stopTimes = new Map<AudioScheduledSourceNode, number>();
  let sealed = false;
  /** Stopping: fadeOut or kill was called. */
  let closing = false;
  let cleanedUp = false;

  function track<T extends AudioNode>(node: T): T {
    nodes.push(node);
    return node;
  }

  const out = track(ctx.createGain());
  const gate = track(ctx.createGain());
  out.connect(gate);
  if (setup.pan !== 0) {
    const panner = track(ctx.createStereoPanner());
    panner.pan.value = setup.pan;
    gate.connect(panner);
    panner.connect(setup.destination);
  } else {
    gate.connect(setup.destination);
  }
  gate.gain.setValueAtTime(setup.fadeIn.floor, t0);
  gate.gain.linearRampToValueAtTime(1, t0 + setup.fadeIn.seconds);

  function cleanup(): void {
    if (cleanedUp) return;
    cleanedUp = true;
    playing.clear();
    for (const node of nodes) node.disconnect();
    setup.onCleanup();
  }

  function cleanupIfDone(): void {
    if (sealed && playing.size === 0) cleanup();
  }

  function stopBy(source: AudioScheduledSourceNode, when: number): void {
    const scheduled = stopTimes.get(source);
    if (scheduled !== undefined && scheduled <= when) return;
    source.stop(when);
    stopTimes.set(source, when);
  }

  function assertOpen(what: string): void {
    if (closing || cleanedUp) {
      throw new Error(`Voice.${what}(): the voice has ended (check voice.ended before building)`);
    }
  }

  const voice: Voice = {
    ctx,
    out,
    t0,
    get ended() {
      return closing || cleanedUp;
    },
    osc(type, freq) {
      assertOpen("osc");
      const osc = track(ctx.createOscillator());
      osc.type = type;
      osc.frequency.value = freq;
      return osc;
    },
    noise(kind, loop = false) {
      assertOpen("noise");
      const source = track(ctx.createBufferSource());
      source.buffer = setup.noise[kind];
      source.loop = loop;
      noiseSources.add(source);
      return source;
    },
    filter(type, freq, q) {
      assertOpen("filter");
      const filter = track(ctx.createBiquadFilter());
      filter.type = type;
      filter.frequency.value = freq;
      if (q !== undefined) filter.Q.value = q;
      return filter;
    },
    gain(value = 1) {
      assertOpen("gain");
      const gain = track(ctx.createGain());
      gain.gain.value = value;
      return gain;
    },
    start(source, when) {
      if (closing || cleanedUp) return;
      source.onended = () => {
        playing.delete(source);
        cleanupIfDone();
      };
      if (noiseSources.has(source)) {
        (source as AudioBufferSourceNode).start(when, setup.random() * NOISE_MAX_OFFSET_S);
      } else {
        source.start(when);
      }
      playing.add(source);
    },
    stop(source, when) {
      if (cleanedUp) return;
      source.stop(when);
      stopTimes.set(source, when);
    },
    env(param, points) {
      if (param === out.gain)
        throw new Error("Voice.env(): never automate out.gain; use a layer gain");
      writeEnvelope(param, points);
    },
  };

  return {
    voice,
    get cleanedUp() {
      return cleanedUp;
    },
    seal() {
      sealed = true;
      cleanupIfDone();
    },
    fadeOut(fadeSeconds, stopAfterSeconds) {
      if (closing || cleanedUp) return;
      closing = true;
      const now = ctx.currentTime;
      holdAt(gate.gain, now);
      gate.gain.setTargetAtTime(0, now, fadeSeconds / 3);
      for (const source of playing) stopBy(source, now + stopAfterSeconds);
      sealed = true;
      cleanupIfDone();
    },
    kill() {
      if (cleanedUp) return;
      closing = true;
      const now = ctx.currentTime;
      for (const source of playing) stopBy(source, now);
      cleanup();
    },
  };
}
