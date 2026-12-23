import type { NoiseBuffers } from "./types";

/** The shortest attack `env` writes after a "set". */
export const MIN_ATTACK_S = 0.003;
/** Exponential ramps never go below this (they cannot reach 0). */
export const EXP_FLOOR = 0.0001;
/** Noise sources start at a random offset in [0, this) seconds into their 2 s buffer. */
export const NOISE_MAX_OFFSET_S = 1.5;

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
  /**
   * Builds a short-lived event (a loop's bubble, pop or crackle) as a child voice. `build` runs at once
   * with a `Voice` whose `t0` is `when` and whose `out` is this voice's `out` (so the event shares the
   * gate, the fades and the pan). The child's nodes are tracked apart from the parent's:
   * - its sources count as the parent's (the parent's clean-up waits for them, and ending the parent
   *   stops them); `build` must schedule a stop for every source it starts;
   * - when the last source it started has ended (the sources' own `ended` signal), the child disconnects
   *   its nodes and the parent forgets them, so a long loop holds only its permanent nodes and the events
   *   still sounding;
   * - a child that starts no source is released as soon as `build` returns;
   * - if `build` throws, the child's started sources are stopped, its nodes released, and the error rethrown.
   * Noise sources of the child start at an offset drawn from `random` (default: the voice's random).
   * Throws, like the factories, once this voice has ended; a child's factories throw once it is released.
   */
  child(when: number, build: (event: Voice) => void, random?: () => number): void;
}

/** The engine's handle on a voice. */
export interface VoiceControl {
  readonly voice: Voice;
  /** True once every node of the voice has been disconnected. */
  readonly cleanedUp: boolean;
  /** Nodes the voice still tracks: its own (out and gate included) plus those of children not yet released. */
  readonly trackedNodes: number;
  /** Allows clean-up: from now on the voice disconnects when no started source is still playing. */
  seal(): void;
  /** Fades the gate to 0 (setTargetAtTime, reaching ~5% after `fadeSeconds`), stops every playing source at now + `stopAfterSeconds`, and seals. */
  fadeOut(fadeSeconds: number, stopAfterSeconds: number): void;
  /** Stops every playing source now (or at its start, if later) and disconnects everything at once (dispose). */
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

/** A child voice's own bookkeeping. */
interface ChildEvent {
  readonly nodes: AudioNode[];
  /** Its started sources whose `onended` has not fired yet. */
  readonly playing: Set<AudioScheduledSourceNode>;
  /** `build` has returned: the child is released once `playing` is empty. */
  sealed: boolean;
  released: boolean;
}

export function createVoice(setup: VoiceSetup): VoiceControl {
  const { ctx } = setup;
  const t0 = ctx.currentTime;
  /** The voice's own nodes (children keep theirs apart). */
  const nodes: AudioNode[] = [];
  const children = new Set<ChildEvent>();
  // Weak: entries of released children's sources must not be kept alive by the voice.
  const noiseSources = new WeakSet<AudioScheduledSourceNode>();
  const stopTimes = new WeakMap<AudioScheduledSourceNode, number>();
  const startTimes = new WeakMap<AudioScheduledSourceNode, number>();
  /** Started sources (the voice's and its children's) whose `onended` has not fired yet. */
  const playing = new Set<AudioScheduledSourceNode>();
  let sealed = false;
  /** Stopping: fadeOut or kill was called. */
  let closing = false;
  let cleanedUp = false;

  const out = ctx.createGain();
  const gate = ctx.createGain();
  nodes.push(out, gate);
  out.connect(gate);
  if (setup.pan !== 0) {
    const panner = ctx.createStereoPanner();
    nodes.push(panner);
    panner.pan.value = setup.pan;
    gate.connect(panner);
    panner.connect(setup.destination);
  } else {
    gate.connect(setup.destination);
  }
  gate.gain.setValueAtTime(setup.fadeIn.floor, t0);
  gate.gain.linearRampToValueAtTime(1, t0 + setup.fadeIn.seconds);

  function releaseChild(child: ChildEvent): void {
    if (child.released) return;
    child.released = true;
    children.delete(child);
    for (const node of child.nodes) node.disconnect();
    child.nodes.length = 0;
    child.playing.clear();
  }

  function cleanup(): void {
    if (cleanedUp) return;
    cleanedUp = true;
    playing.clear();
    for (const child of [...children]) releaseChild(child);
    for (const node of nodes) node.disconnect();
    setup.onCleanup();
  }

  function cleanupIfDone(): void {
    if (sealed && playing.size === 0) cleanup();
  }

  /** Stops `source` by `when` (never later than an earlier stop, never before its own start). */
  function stopBy(source: AudioScheduledSourceNode, requested: number): void {
    const when = Math.max(requested, startTimes.get(source) ?? requested);
    const scheduled = stopTimes.get(source);
    if (scheduled !== undefined && scheduled <= when) return;
    source.stop(when);
    stopTimes.set(source, when);
  }

  /** The Voice API over one set of nodes: the voice's own (`owner` null) or a child's. */
  function api(owner: ChildEvent | null, start0: number, random: () => number): Voice {
    const closed = () => closing || cleanedUp || (owner?.released ?? false);
    const own = owner ? owner.nodes : nodes;
    function open(what: string): void {
      if (closed()) {
        throw new Error(`Voice.${what}(): the voice has ended (check voice.ended before building)`);
      }
    }
    function track<T extends AudioNode>(node: T): T {
      own.push(node);
      return node;
    }
    return {
      ctx,
      out,
      t0: start0,
      get ended() {
        return closed();
      },
      osc(type, freq) {
        open("osc");
        const osc = track(ctx.createOscillator());
        osc.type = type;
        osc.frequency.value = freq;
        return osc;
      },
      noise(kind, loop = false) {
        open("noise");
        const source = track(ctx.createBufferSource());
        source.buffer = setup.noise[kind];
        source.loop = loop;
        noiseSources.add(source);
        return source;
      },
      filter(type, freq, q) {
        open("filter");
        const filter = track(ctx.createBiquadFilter());
        filter.type = type;
        filter.frequency.value = freq;
        if (q !== undefined) filter.Q.value = q;
        return filter;
      },
      gain(value = 1) {
        open("gain");
        const gain = track(ctx.createGain());
        gain.gain.value = value;
        return gain;
      },
      start(source, when) {
        if (closed()) return;
        source.onended = () => {
          playing.delete(source);
          if (owner) {
            owner.playing.delete(source);
            if (owner.sealed && owner.playing.size === 0) releaseChild(owner);
          }
          cleanupIfDone();
        };
        if (noiseSources.has(source)) {
          (source as AudioBufferSourceNode).start(when, random() * NOISE_MAX_OFFSET_S);
        } else {
          source.start(when);
        }
        startTimes.set(source, when);
        playing.add(source);
        owner?.playing.add(source);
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
      child(when, build, childRandom) {
        makeChild(when, build, childRandom ?? setup.random);
      },
    };
  }

  function makeChild(when: number, build: (event: Voice) => void, random: () => number): void {
    if (closing || cleanedUp) {
      throw new Error("Voice.child(): the voice has ended (check voice.ended before building)");
    }
    const child: ChildEvent = { nodes: [], playing: new Set(), sealed: false, released: false };
    children.add(child);
    try {
      build(api(child, when, random));
    } catch (error) {
      for (const source of child.playing) stopBy(source, ctx.currentTime);
      releaseChild(child);
      throw error;
    }
    child.sealed = true;
    if (child.playing.size === 0) releaseChild(child);
  }

  const voice = api(null, t0, setup.random);

  return {
    voice,
    get cleanedUp() {
      return cleanedUp;
    },
    get trackedNodes() {
      let count = nodes.length;
      for (const child of children) count += child.nodes.length;
      return count;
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
