/**
 * A hand-written stand-in for the Web Audio `AudioContext`, for tests (neither Node nor jsdom has one).
 * It implements only the members the audio engine uses, records every node and every automation call,
 * and rejects what the real API rejects (exponential ramps to 0, start twice, stop before start…).
 * Time moves only through `advance(seconds)`, which also fires `onended` of the sources whose stop time
 * it passes, in time order.
 */

export type AutomationEvent =
  | {
      type: "setValueAtTime" | "linearRampToValueAtTime" | "exponentialRampToValueAtTime";
      value: number;
      time: number;
    }
  | { type: "setTargetAtTime"; value: number; time: number; timeConstant: number }
  | { type: "cancelScheduledValues" | "cancelAndHoldAtTime"; time: number };

export type FakeNodeKind =
  "oscillator" | "buffersource" | "gain" | "biquad" | "panner" | "compressor" | "destination";

function checkTime(time: number): void {
  if (!Number.isFinite(time)) throw new TypeError(`non-finite time ${time}`);
  if (time < 0) throw new RangeError(`negative time ${time}`);
}

function checkValue(value: number): void {
  if (!Number.isFinite(value)) throw new TypeError(`non-finite value ${value}`);
}

export class FakeParam {
  private current: number;
  /** Every automation call, in call order. */
  readonly events: AutomationEvent[] = [];
  /** Every direct `param.value = x` assignment, in order (the initial default is not one). Not part of `events`. */
  readonly assignments: number[] = [];

  constructor(
    readonly name: string,
    readonly defaultValue: number,
  ) {
    this.current = defaultValue;
  }

  get value(): number {
    return this.current;
  }

  set value(next: number) {
    checkValue(next);
    this.assignments.push(next);
    this.current = next;
  }

  setValueAtTime(value: number, time: number): this {
    checkValue(value);
    checkTime(time);
    this.events.push({ type: "setValueAtTime", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    checkValue(value);
    checkTime(time);
    this.events.push({ type: "linearRampToValueAtTime", value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    checkValue(value);
    checkTime(time);
    if (value === 0) throw new RangeError("exponentialRampToValueAtTime: value must not be 0");
    this.events.push({ type: "exponentialRampToValueAtTime", value, time });
    return this;
  }

  setTargetAtTime(value: number, time: number, timeConstant: number): this {
    checkValue(value);
    checkTime(time);
    checkValue(timeConstant);
    if (timeConstant < 0) throw new RangeError(`negative time constant ${timeConstant}`);
    this.events.push({ type: "setTargetAtTime", value, time, timeConstant });
    return this;
  }

  /**
   * Present unless the context was built with `{ cancelAndHold: false }` (like Firefox, which lacks it),
   * so tests can exercise both the production path and the fallback.
   */
  cancelAndHoldAtTime: ((time: number) => this) | undefined = (time: number) => {
    checkTime(time);
    this.events.push({ type: "cancelAndHoldAtTime", time });
    return this;
  };

  cancelScheduledValues(time: number): this {
    checkTime(time);
    this.events.push({ type: "cancelScheduledValues", time });
    return this;
  }
}

export class FakeNode {
  /** Every `connect` target, in call order. */
  readonly connections: Array<FakeNode | FakeParam> = [];
  disconnected = false;

  constructor(
    readonly context: FakeAudioContext,
    readonly kind: FakeNodeKind,
  ) {}

  connect<T extends FakeNode>(target: T): T;
  connect(target: FakeParam): undefined;
  connect(target: FakeNode | FakeParam): FakeNode | undefined {
    this.connections.push(target);
    return target instanceof FakeNode ? target : undefined;
  }

  /** Only the no-argument form (disconnect from everything) is implemented. */
  disconnect(...args: unknown[]): void {
    if (args.length > 0) throw new Error("FakeAudioContext: disconnect(target) is not implemented");
    this.disconnected = true;
  }

  /** The node's AudioParams. */
  params(): FakeParam[] {
    return Object.values(this).filter((v): v is FakeParam => v instanceof FakeParam);
  }
}

export class FakeGainNode extends FakeNode {
  readonly gain = new FakeParam("gain", 1);

  constructor(context: FakeAudioContext) {
    super(context, "gain");
  }
}

export class FakeSourceNode extends FakeNode {
  started = false;
  startedAt: number | null = null;
  offset: number | null = null;
  stoppedAt: number | null = null;
  ended = false;
  onended: (() => void) | null = null;

  start(when = 0, offset?: number): void {
    if (this.started) throw new Error("InvalidStateError: start() called twice");
    checkTime(when);
    this.started = true;
    this.startedAt = when;
    this.offset = offset ?? null;
    this.context.sourceStarted(this);
  }

  stop(when = 0): void {
    if (!this.started) throw new Error("InvalidStateError: stop() before start()");
    checkTime(when);
    if (!this.ended) this.stoppedAt = when;
  }
}

/** A periodic wave as built by `createPeriodicWave`, with its coefficients recorded. */
export class FakePeriodicWave {
  constructor(
    readonly real: readonly number[],
    readonly imag: readonly number[],
    readonly disableNormalization: boolean,
  ) {}
}

export class FakeOscillatorNode extends FakeSourceNode {
  type: OscillatorType = "sine";
  readonly frequency = new FakeParam("frequency", 440);
  readonly detune = new FakeParam("detune", 0);
  /** The wave given to `setPeriodicWave`, if any (the type is then "custom"). */
  periodicWave: FakePeriodicWave | null = null;

  constructor(context: FakeAudioContext) {
    super(context, "oscillator");
  }

  setPeriodicWave(wave: FakePeriodicWave): void {
    this.periodicWave = wave;
    this.type = "custom";
  }
}

export class FakeAudioBuffer {
  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(channel: number): Float32Array {
    const data = this.channels[channel];
    if (!data) throw new RangeError(`no channel ${channel}`);
    return data;
  }
}

export class FakeBufferSourceNode extends FakeSourceNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  readonly playbackRate = new FakeParam("playbackRate", 1);
  readonly detune = new FakeParam("detune", 0);

  constructor(context: FakeAudioContext) {
    super(context, "buffersource");
  }
}

export class FakeBiquadFilterNode extends FakeNode {
  type: BiquadFilterType = "lowpass";
  readonly frequency = new FakeParam("frequency", 350);
  readonly Q = new FakeParam("Q", 1);
  readonly gain = new FakeParam("gain", 0);
  readonly detune = new FakeParam("detune", 0);

  constructor(context: FakeAudioContext) {
    super(context, "biquad");
  }
}

export class FakeStereoPannerNode extends FakeNode {
  readonly pan = new FakeParam("pan", 0);

  constructor(context: FakeAudioContext) {
    super(context, "panner");
  }
}

export class FakeDynamicsCompressorNode extends FakeNode {
  readonly threshold = new FakeParam("threshold", -24);
  readonly knee = new FakeParam("knee", 30);
  readonly ratio = new FakeParam("ratio", 12);
  readonly attack = new FakeParam("attack", 0.003);
  readonly release = new FakeParam("release", 0.25);

  constructor(context: FakeAudioContext) {
    super(context, "compressor");
  }
}

interface NodeByKind {
  oscillator: FakeOscillatorNode;
  buffersource: FakeBufferSourceNode;
  gain: FakeGainNode;
  biquad: FakeBiquadFilterNode;
  panner: FakeStereoPannerNode;
  compressor: FakeDynamicsCompressorNode;
}

export interface FakeContextOptions {
  /** Default 48000. */
  sampleRate?: number;
  /** Whether params have `cancelAndHoldAtTime`. Default true. */
  cancelAndHold?: boolean;
}

export class FakeAudioContext {
  /** How many fakes were ever constructed (for "nothing before unlock" tests). */
  static contextsCreated = 0;

  /** Every node created, in creation order (the destination is not included). */
  readonly nodes: FakeNode[] = [];
  readonly destination: FakeNode;
  readonly sampleRate: number;
  /** False when built with `{ cancelAndHold: false }`: params then lack `cancelAndHoldAtTime`. */
  readonly supportsCancelAndHold: boolean;
  /** A new context starts suspended, as one created outside a user gesture does. */
  state: AudioContextState = "suspended";
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  private time = 0;
  /** Started sources whose `onended` has not fired yet (what `advance` looks at). */
  private readonly pending = new Set<FakeSourceNode>();
  /** Creation index of each node: equal stop times end in creation order. */
  private readonly created = new WeakMap<FakeNode, number>();

  constructor(options: FakeContextOptions = {}) {
    FakeAudioContext.contextsCreated++;
    this.sampleRate = options.sampleRate ?? 48000;
    this.supportsCancelAndHold = options.cancelAndHold ?? true;
    this.destination = new FakeNode(this, "destination");
  }

  get currentTime(): number {
    return this.time;
  }

  /**
   * Moves the clock forward. Fires `onended` once for every started source whose stop time is now
   * reached, in stop-time order, with `currentTime` at that stop time during the callback.
   */
  advance(seconds: number): void {
    if (this.state !== "running") throw new Error(`advance() on a ${this.state} context`);
    if (!(seconds >= 0)) throw new RangeError(`advance(${seconds})`);
    const target = this.time + seconds;
    for (;;) {
      let next: FakeSourceNode | undefined;
      for (const node of this.pending) {
        if (node.stoppedAt === null || node.stoppedAt > target) continue;
        if (
          !next ||
          node.stoppedAt < (next.stoppedAt as number) ||
          (node.stoppedAt === next.stoppedAt &&
            (this.created.get(node) ?? 0) < (this.created.get(next) ?? 0))
        )
          next = node;
      }
      if (!next) break;
      this.time = Math.max(this.time, next.stoppedAt as number);
      next.ended = true;
      this.pending.delete(next);
      next.onended?.();
    }
    this.time = target;
  }

  nodesOfKind<K extends keyof NodeByKind>(kind: K): NodeByKind[K][] {
    return this.nodes.filter((n): n is NodeByKind[K] => n.kind === kind);
  }

  createOscillator(): FakeOscillatorNode {
    return this.track(new FakeOscillatorNode(this));
  }

  createBufferSource(): FakeBufferSourceNode {
    return this.track(new FakeBufferSourceNode(this));
  }

  createGain(): FakeGainNode {
    return this.track(new FakeGainNode(this));
  }

  createBiquadFilter(): FakeBiquadFilterNode {
    return this.track(new FakeBiquadFilterNode(this));
  }

  createStereoPanner(): FakeStereoPannerNode {
    return this.track(new FakeStereoPannerNode(this));
  }

  createDynamicsCompressor(): FakeDynamicsCompressorNode {
    return this.track(new FakeDynamicsCompressorNode(this));
  }

  /** Records the coefficients; `constraints.disableNormalization` defaults to false, as in the real API. */
  createPeriodicWave(
    real: ArrayLike<number>,
    imag: ArrayLike<number>,
    constraints: { disableNormalization?: boolean } = {},
  ): FakePeriodicWave {
    if (real.length !== imag.length || real.length < 2)
      throw new Error("IndexSizeError: real and imag must have the same length, at least 2");
    return new FakePeriodicWave(
      Array.from(real),
      Array.from(imag),
      constraints.disableNormalization ?? false,
    );
  }

  /** Called by a source when it starts: `advance` only looks at started sources that have not ended. */
  sourceStarted(source: FakeSourceNode): void {
    this.pending.add(source);
  }

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): FakeAudioBuffer {
    return new FakeAudioBuffer(numberOfChannels, length, sampleRate);
  }

  resume(): Promise<void> {
    this.resumeCalls++;
    if (this.state === "closed")
      return Promise.reject(new Error("InvalidStateError: context is closed"));
    this.state = "running";
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.suspendCalls++;
    if (this.state === "closed")
      return Promise.reject(new Error("InvalidStateError: context is closed"));
    this.state = "suspended";
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls++;
    if (this.state === "closed")
      return Promise.reject(new Error("InvalidStateError: context is closed"));
    this.state = "closed";
    return Promise.resolve();
  }

  private track<T extends FakeNode>(node: T): T {
    if (!this.supportsCancelAndHold) {
      for (const param of node.params()) param.cancelAndHoldAtTime = undefined;
    }
    this.created.set(node, this.nodes.length);
    this.nodes.push(node);
    return node;
  }
}

export interface FakeContextHarness {
  /** Pass as `AudioEngineOptions.createContext`: builds a new FakeAudioContext on each call. */
  readonly createContext: () => AudioContext;
  /** How many times `createContext` was called. */
  readonly calls: number;
  /** The context built by the last call; throws if none was built yet. */
  readonly fake: FakeAudioContext;
}

export function createFakeContext(options: FakeContextOptions = {}): FakeContextHarness {
  let calls = 0;
  let last: FakeAudioContext | undefined;
  return {
    createContext: () => {
      calls++;
      last = new FakeAudioContext(options);
      return last as unknown as AudioContext;
    },
    get calls() {
      return calls;
    },
    get fake() {
      if (!last) throw new Error("createContext() has not been called");
      return last;
    },
  };
}
