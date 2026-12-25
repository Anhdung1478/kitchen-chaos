import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAudioEngine, loopRegistry, ONE_SHOT_MAX_AT_ONCE, oneShotRegistry } from "./engine";
import {
  createFakeContext,
  FakeAudioContext,
  FakeGainNode,
  type AutomationEvent,
  type FakeNode,
  FakeSourceNode,
} from "./testing/fake-audio-context";
import type {
  AudioEngineOptions,
  LoopHandle,
  LoopName,
  LoopSynth,
  OneShotName,
  OneShotSynth,
  SynthParams,
} from "./types";
import type { Voice } from "./voice";

// ---------------------------------------------------------------- helpers

const savedOneShots = { ...oneShotRegistry };
const savedLoops = { ...loopRegistry };

// The engine tests use a plain test loop for "boil", independent of the real loop recipes.
beforeEach(() => {
  loopRegistry.boil = testLoop();
});

afterEach(() => {
  for (const key of Object.keys(oneShotRegistry)) delete oneShotRegistry[key as OneShotName];
  for (const key of Object.keys(loopRegistry)) delete loopRegistry[key as LoopName];
  Object.assign(oneShotRegistry, savedOneShots);
  Object.assign(loopRegistry, savedLoops);
});

/** A deterministic random source (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ManualTimer {
  set(fn: () => void, ms: number): number;
  clear(id: number): void;
  fire(): void;
  readonly active: number[];
}

function manualTimer(): ManualTimer {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  return {
    set(fn, ms) {
      const id = next++;
      timers.set(id, { fn, ms });
      return id;
    },
    clear(id) {
      timers.delete(id);
    },
    fire() {
      for (const { fn } of [...timers.values()]) fn();
    },
    get active() {
      return [...timers.values()].map((t) => t.ms);
    },
  };
}

function setup(options: Partial<AudioEngineOptions> = {}) {
  const harness = createFakeContext();
  const timer = manualTimer();
  const engine = createAudioEngine({
    createContext: harness.createContext,
    now: () => (harness.calls > 0 ? harness.fake.currentTime * 1000 : 0),
    timer,
    random: seeded(7),
    ...options,
  });
  return { harness, timer, engine };
}

async function running(options: Partial<AudioEngineOptions> = {}) {
  const s = setup(options);
  await s.engine.unlock();
  return { ...s, fake: s.harness.fake };
}

/** A one-shot of `seconds` with a clean 5 ms attack and exponential decay. */
function toneSound(seconds: number): OneShotSynth {
  return (v, p) => {
    const osc = v.osc("sine", 440 * p.pitch);
    const layer = v.gain(0);
    osc.connect(layer);
    layer.connect(v.out);
    v.env(layer.gain, [
      ["set", 0, v.t0],
      ["lin", p.gain, v.t0 + 0.005],
      ["exp", 0.0001, v.t0 + seconds],
    ]);
    v.start(osc, v.t0);
    v.stop(osc, v.t0 + seconds);
  };
}

/** A loop: a looping brown-noise bed, plus a tick spy. */
function testLoop(tick?: LoopHandle["tick"]): LoopSynth {
  return (v, p) => {
    const bed = v.noise("brown", true);
    const lowpass = v.filter("lowpass", 500);
    const level = v.gain(p.gain);
    bed.connect(lowpass);
    lowpass.connect(level);
    level.connect(v.out);
    v.start(bed, v.t0);
    return tick ? { tick } : {};
  };
}

function only<T>(items: T[]): T {
  expect(items).toHaveLength(1);
  return items[0] as T;
}

function graph(fake: FakeAudioContext) {
  const compressor = only(fake.nodesOfKind("compressor"));
  const master = only(fake.nodesOfKind("gain").filter((n) => n.connections.includes(compressor)));
  const buses = fake.nodesOfKind("gain").filter((n) => n.connections.includes(master));
  return { compressor, master, buses };
}

/** Voice gates (the engine-owned output gain of each voice): gains connected to a bus directly or through a panner. */
function gates(fake: FakeAudioContext): FakeGainNode[] {
  const { buses } = graph(fake);
  const targets = new Set<unknown>(buses);
  for (const panner of fake.nodesOfKind("panner")) {
    if (buses.some((b) => panner.connections.includes(b))) targets.add(panner);
  }
  return fake
    .nodesOfKind("gain")
    .filter((g) => !buses.includes(g) && g.connections.some((c) => targets.has(c)));
}

/** Voice `out` nodes (where synths write their envelope): gains connected to a gate. */
function outs(fake: FakeAudioContext): FakeGainNode[] {
  const all = new Set<unknown>(gates(fake));
  return fake.nodesOfKind("gain").filter((g) => g.connections.some((c) => all.has(c)));
}

/** Layer gains: gains connected to a voice `out` (where synths put their envelopes). */
function layers(fake: FakeAudioContext): FakeGainNode[] {
  const all = new Set<unknown>(outs(fake));
  return fake.nodesOfKind("gain").filter((g) => g.connections.some((c) => all.has(c)));
}

/** The bus that voices connect to (needs at least one voice to have been created). */
function sfxBus(fake: FakeAudioContext): FakeGainNode {
  const { buses } = graph(fake);
  const gate = gates(fake)[0];
  expect(gate).toBeDefined();
  const panner = fake.nodesOfKind("panner").find((p) => gate?.connections.includes(p));
  const target = panner ?? gate;
  return only(buses.filter((b) => target?.connections.includes(b)));
}

function lastValue(node: FakeGainNode): number | undefined {
  const last = node.gain.events.at(-1);
  return last && "value" in last ? last.value : undefined;
}

function liveCount(fake: FakeAudioContext): number {
  return fake.nodes.filter((n) => !n.disconnected).length;
}

/** The param starts with a "set" to 0 or 0.0001 followed by a ramp at least 3 ms later. */
function expectSoftStart(events: readonly AutomationEvent[]): void {
  const [first, second] = events;
  expect(first?.type).toBe("setValueAtTime");
  expect([0, 0.0001]).toContain(first && "value" in first ? first.value : -1);
  expect(["linearRampToValueAtTime", "exponentialRampToValueAtTime"]).toContain(second?.type);
  expect((second?.time ?? 0) - (first?.time ?? 0)).toBeGreaterThanOrEqual(0.003 - 1e-9);
}

/**
 * No clicks: every voice gate, and every layer gain a synth automated, starts silent with an attack
 * of at least 3 ms; no voice `out` is automated; no exponential ramp anywhere targets 0.
 */
function expectNoClicks(fake: FakeAudioContext): void {
  const allGates = gates(fake);
  expect(allGates.length).toBeGreaterThan(0);
  for (const gate of allGates) expectSoftStart(gate.gain.events);
  for (const out of outs(fake)) expect(out.gain.events).toEqual([]);
  for (const layer of layers(fake)) {
    if (layer.gain.events.length > 0) expectSoftStart(layer.gain.events);
  }
  for (const node of fake.nodes) {
    for (const param of node.params()) {
      for (const e of param.events) {
        if (e.type === "exponentialRampToValueAtTime") expect(e.value).toBeGreaterThan(0);
      }
    }
  }
}

// ---------------------------------------------------------------- tests

describe("before unlock()", () => {
  it("createAudioEngine creates no context and starts locked", () => {
    const factory = vi.fn(() => new FakeAudioContext() as unknown as AudioContext);
    const timer = manualTimer();
    const engine = createAudioEngine({ createContext: factory, timer });
    expect(factory).not.toHaveBeenCalled();
    expect(engine.state).toBe("locked");
    expect(timer.active).toEqual([]);
  });

  it("needs no browser globals until unlock (defaults are lazy)", () => {
    const engine = createAudioEngine();
    expect(engine.state).toBe("locked");
    expect(engine.play("uiClick")).toBe(false);
    engine.startLoop("boil", "a");
    engine.setVolumes({ master: 0.1, music: 0.2, sfx: 0.3 });
    expect(engine.getVolumes()).toEqual({ master: 0.1, music: 0.2, sfx: 0.3 });
  });

  it("play returns false and creates nothing", () => {
    const before = FakeAudioContext.contextsCreated;
    const { harness, engine } = setup();
    expect(engine.play("uiClick")).toBe(false);
    expect(harness.calls).toBe(0);
    expect(FakeAudioContext.contextsCreated).toBe(before);
  });

  it("startLoop is ignored and creates nothing", () => {
    const before = FakeAudioContext.contextsCreated;
    const { harness, timer, engine } = setup();
    engine.startLoop("boil", "a");
    expect(engine.activeLoopKeys()).toEqual([]);
    engine.stopLoop("a");
    engine.stopAllLoops();
    expect(harness.calls).toBe(0);
    expect(timer.active).toEqual([]);
    expect(FakeAudioContext.contextsCreated).toBe(before);
  });

  it("suspend and resume are no-ops", async () => {
    const { harness, engine } = setup();
    await engine.suspend();
    expect(engine.state).toBe("locked");
    await engine.resume();
    expect(engine.state).toBe("locked");
    expect(harness.calls).toBe(0);
  });
});

describe("unlock()", () => {
  it("creates one context, also when called twice or concurrently", async () => {
    const { harness, engine } = setup();
    const p1 = engine.unlock();
    const p2 = engine.unlock();
    expect(p2).toBe(p1);
    await Promise.all([p1, p2]);
    await engine.unlock();
    expect(harness.calls).toBe(1);
    expect(engine.state).toBe("running");
    expect(harness.fake.state).toBe("running");
  });

  it("retries resume() when called again while the context is still waiting to resume", async () => {
    const fake = new FakeAudioContext();
    const realResume = fake.resume.bind(fake);
    let release: (() => void) | undefined;
    // The browser holds the first resume() (no user activation yet).
    fake.resume = () => {
      fake.resumeCalls++;
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    const engine = createAudioEngine({ createContext: () => fake as unknown as AudioContext });
    const p1 = engine.unlock();
    expect(fake.resumeCalls).toBe(1);
    expect(engine.state).toBe("locked");
    fake.resume = realResume;
    const p2 = engine.unlock();
    expect(p2).toBe(p1);
    expect(fake.resumeCalls).toBe(2);
    release?.();
    await p1;
    expect(engine.state).toBe("running");
  });

  it("builds sfx and music buses into a master gain and one compressor", async () => {
    const { fake } = await running();
    const { compressor, master, buses } = graph(fake);
    expect(compressor.connections).toEqual([fake.destination]);
    expect(master.connections).toEqual([compressor]);
    expect(buses).toHaveLength(2);
    expect(compressor.threshold.value).toBe(-14);
    expect(compressor.knee.value).toBe(10);
    expect(compressor.ratio.value).toBe(6);
    expect(compressor.attack.value).toBe(0.003);
    expect(compressor.release.value).toBe(0.2);
  });

  it("builds three 2-second mono noise buffers at the context sample rate", async () => {
    let params: SynthParams | undefined;
    oneShotRegistry.uiClick = (v, p) => {
      params = p;
      toneSound(0.05)(v, p);
    };
    const { fake, engine } = await running();
    engine.play("uiClick");
    expect(params).toBeDefined();
    const noise = params?.noise;
    for (const buffer of [noise?.white, noise?.pink, noise?.brown]) {
      expect(buffer?.numberOfChannels).toBe(1);
      expect(buffer?.length).toBe(2 * fake.sampleRate);
      expect(buffer?.sampleRate).toBe(fake.sampleRate);
    }
    const white = noise?.white.getChannelData(0) ?? new Float32Array();
    const brown = noise?.brown.getChannelData(0) ?? new Float32Array();
    const pink = noise?.pink.getChannelData(0) ?? new Float32Array();
    const peak = (data: Float32Array) => data.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    expect(peak(white)).toBeLessThanOrEqual(1);
    expect(peak(white)).toBeGreaterThan(0.9);
    expect(peak(brown)).toBeCloseTo(0.9, 5);
    expect(peak(pink)).toBeGreaterThan(0);
    expect(peak(pink)).toBeLessThan(1.5);
  });
});

describe("volumes", () => {
  it("defaults to master 0.8, music 0.6, sfx 0.9 and applies the squares at unlock", async () => {
    const { fake, engine } = await running();
    expect(engine.getVolumes()).toEqual({ master: 0.8, music: 0.6, sfx: 0.9 });
    engine.play("uiClick");
    const { master, buses } = graph(fake);
    const sfx = sfxBus(fake);
    const music = only(buses.filter((b) => b !== sfx));
    expect(lastValue(master)).toBeCloseTo(0.64);
    expect(lastValue(music)).toBeCloseTo(0.36);
    expect(lastValue(sfx)).toBeCloseTo(0.81);
  });

  it("remembers volumes set before unlock and applies them as the initial bus values", async () => {
    const { harness, engine } = setup();
    engine.setVolumes({ master: 0.5, music: 0.25, sfx: 1 });
    expect(harness.calls).toBe(0);
    await engine.unlock();
    const fake = harness.fake;
    engine.play("uiClick");
    const { master, buses } = graph(fake);
    const sfx = sfxBus(fake);
    const music = only(buses.filter((b) => b !== sfx));
    expect(lastValue(master)).toBe(0.25);
    expect(lastValue(music)).toBe(0.0625);
    expect(lastValue(sfx)).toBe(1);
  });

  it("after unlock, ramps each bus to v² with setTargetAtTime and clamps to 0–1", async () => {
    const { fake, engine } = await running();
    engine.play("uiClick");
    const { master, buses } = graph(fake);
    const sfx = sfxBus(fake);
    const music = only(buses.filter((b) => b !== sfx));
    fake.advance(0.5);
    engine.setVolumes({ master: 0.5, music: 1.7, sfx: -2 });
    expect(master.gain.events.at(-1)).toEqual({
      type: "setTargetAtTime",
      value: 0.25,
      time: 0.5,
      timeConstant: 0.02,
    });
    expect(music.gain.events.at(-1)).toEqual({
      type: "setTargetAtTime",
      value: 1,
      time: 0.5,
      timeConstant: 0.02,
    });
    expect(sfx.gain.events.at(-1)).toEqual({
      type: "setTargetAtTime",
      value: 0,
      time: 0.5,
      timeConstant: 0.02,
    });
    expect(engine.getVolumes()).toEqual({ master: 0.5, music: 1, sfx: 0 });
  });

  it("clamps volumes set before unlock and returns copies", () => {
    const { engine } = setup();
    engine.setVolumes({ master: 3, music: -1, sfx: 0.5 });
    const v = engine.getVolumes();
    expect(v).toEqual({ master: 1, music: 0, sfx: 0.5 });
    v.master = 0;
    expect(engine.getVolumes().master).toBe(1);
  });
});

describe("play()", () => {
  it("returns false for a sound with no registered synth", async () => {
    delete oneShotRegistry.dash;
    const { fake, engine } = await running();
    const before = fake.nodes.length;
    expect(engine.play("dash")).toBe(false);
    expect(fake.nodes.length).toBe(before);
  });

  it("passes clamped options and the sound's level to the synth", async () => {
    const calls: SynthParams[] = [];
    oneShotRegistry.uiClick = (v, p) => {
      calls.push(p);
      toneSound(0.05)(v, p);
    };
    const { fake, engine } = await running();
    expect(engine.play("uiClick", { gain: 5, pitch: 10 })).toBe(true);
    fake.advance(0.1);
    expect(engine.play("uiClick", { gain: 0.5, pitch: 0.1 })).toBe(true);
    fake.advance(0.1);
    expect(engine.play("uiClick")).toBe(true);
    expect(calls.map((p) => [p.gain, p.pitch, p.counter])).toEqual([
      [0.3, 2, 0],
      [0.15, 0.5, 1],
      [0.3, 1, 2],
    ]);
  });

  it("returns false for options that are invalid after clamping", async () => {
    const { fake, engine } = await running();
    const before = fake.nodes.length;
    expect(engine.play("uiClick", { gain: Number.NaN })).toBe(false);
    expect(engine.play("uiClick", { pitch: Number.NaN })).toBe(false);
    expect(engine.play("uiClick", { pan: Number.NaN })).toBe(false);
    expect(fake.nodes.length).toBe(before);
    // Refusals did not use the rate limiter's slot.
    expect(engine.play("uiClick")).toBe(true);
  });

  it("is rate limited per sound", async () => {
    oneShotRegistry.chop = toneSound(0.05);
    const { fake, engine } = await running();
    expect(engine.play("chop")).toBe(true);
    fake.advance(0.04);
    expect(engine.play("chop")).toBe(false);
    fake.advance(0.05);
    expect(engine.play("chop")).toBe(true);
  });

  it("makes one horn of two warnings within 200 ms", async () => {
    oneShotRegistry.carHorn = toneSound(0.05);
    const { fake, engine } = await running();
    expect(engine.play("carHorn")).toBe(true);
    fake.advance(0.19);
    expect(engine.play("carHorn")).toBe(false);
    fake.advance(0.02);
    expect(engine.play("carHorn")).toBe(true);
  });

  it("allows at most 30 one-shot starts in any rolling second", async () => {
    oneShotRegistry.orderNew = toneSound(0.01);
    const { fake, engine } = await running();
    let started = 0;
    for (let i = 0; i < 40; i++) {
      if (engine.play("orderNew")) started++;
      fake.advance(0.025);
    }
    // 40 calls over 1 s: the first 30 start, the rest are refused.
    expect(started).toBe(30);
  });

  it("adds a stereo panner only when pan is not 0", async () => {
    const { fake, engine } = await running();
    engine.play("uiClick", { pan: 0 });
    expect(fake.nodesOfKind("panner")).toEqual([]);
    fake.advance(0.1);
    engine.play("uiClick", { pan: 0.5 });
    const panner = only(fake.nodesOfKind("panner"));
    expect(panner.pan.value).toBe(0.5);
    const sfx = sfxBus(fake);
    expect(panner.connections).toEqual([sfx]);
    const out = gates(fake)[1];
    expect(out?.connections).toEqual([panner]);
    fake.advance(0.1);
    engine.play("uiClick", { pan: -7 });
    expect(fake.nodesOfKind("panner")[1]?.pan.value).toBe(-1);
  });

  it("starts noise sources at a random offset of up to 1.5 s into the buffer", async () => {
    oneShotRegistry.burnt = (v, p) => {
      const n = v.noise("pink");
      const layer = v.gain(0);
      n.connect(layer);
      layer.connect(v.out);
      v.env(layer.gain, [
        ["set", 0, v.t0],
        ["lin", p.gain, v.t0 + 0.005],
        ["exp", 0.0001, v.t0 + 0.1],
      ]);
      v.start(n, v.t0);
      v.stop(n, v.t0 + 0.1);
      expect(n.buffer).toBe(p.noise.pink);
      expect(n.loop).toBe(false);
    };
    const { fake, engine } = await running();
    expect(engine.play("burnt")).toBe(true);
    const source = only(fake.nodesOfKind("buffersource"));
    expect(source.offset).toBeGreaterThanOrEqual(0);
    expect(source.offset).toBeLessThan(1.5);
  });
});

describe("Voice.env", () => {
  it("enforces a 3 ms minimum attack and the 0.0001 floor for exponential ramps", async () => {
    oneShotRegistry.chop = (v) => {
      const osc = v.osc("triangle", 520);
      const layer = v.gain(0);
      osc.connect(layer);
      layer.connect(v.out);
      v.env(layer.gain, [
        ["set", 0, v.t0],
        ["lin", 1, v.t0 + 0.001],
        ["exp", 0, v.t0 + 0.05],
      ]);
      v.env(osc.frequency, [
        ["set", 0, v.t0],
        ["exp", 90, v.t0 + 0.08],
      ]);
      v.start(osc, v.t0);
      v.stop(osc, v.t0 + 0.08);
    };
    const { fake, engine } = await running();
    fake.advance(1);
    engine.play("chop");
    const out = only(layers(fake));
    expect(out.gain.events).toEqual([
      { type: "setValueAtTime", value: 0, time: 1 },
      { type: "linearRampToValueAtTime", value: 1, time: 1.003 },
      { type: "exponentialRampToValueAtTime", value: 0.0001, time: 1.05 },
    ]);
    const osc = only(fake.nodesOfKind("oscillator"));
    expect(osc.type).toBe("triangle");
    // A "set" to 0 right before an exponential ramp is raised to the floor.
    expect(osc.frequency.events).toEqual([
      { type: "setValueAtTime", value: 0.0001, time: 1 },
      { type: "exponentialRampToValueAtTime", value: 90, time: 1.08 },
    ]);
  });

  it("keeps point times in order when the attack is lengthened", async () => {
    oneShotRegistry.chop = (v) => {
      const osc = v.osc("sine", 200);
      const layer = v.gain(0);
      osc.connect(layer);
      layer.connect(v.out);
      v.env(layer.gain, [
        ["set", 0.0001, v.t0],
        ["lin", 1, v.t0 + 0.001],
        ["lin", 0.5, v.t0 + 0.002],
        ["exp", 0.0001, v.t0 + 0.05],
      ]);
      v.start(osc, v.t0);
      v.stop(osc, v.t0 + 0.05);
    };
    const { fake, engine } = await running();
    engine.play("chop");
    const times = only(layers(fake)).gain.events.map((e) => e.time);
    expect(times).toEqual([0, 0.003, 0.003, 0.05]);
  });
});

describe("one-shot voice pool", () => {
  it("steals the oldest voice when over maxOneShotVoices", async () => {
    oneShotRegistry.orderNew = toneSound(1);
    const { fake, engine } = await running({ maxOneShotVoices: 3 });
    const firstNodes: FakeNode[] = [];
    for (let i = 0; i < 3; i++) {
      const before = fake.nodes.length;
      expect(engine.play("orderNew")).toBe(true);
      if (i === 0) firstNodes.push(...fake.nodes.slice(before));
      fake.advance(0.1);
    }
    expect(gates(fake)).toHaveLength(3);
    const [firstOut] = gates(fake);
    const firstSource = only(firstNodes.filter((n) => n instanceof FakeSourceNode));

    expect(engine.play("orderNew")).toBe(true); // t = 0.3
    const steal = firstOut?.gain.events.find((e) => e.type === "setTargetAtTime");
    expect(steal).toMatchObject({ value: 0, time: expect.closeTo(0.3, 9) });
    expect(firstSource.stoppedAt).toBeCloseTo(0.35);
    expect(firstOut?.disconnected).toBe(false);

    fake.advance(0.1);
    for (const node of firstNodes) expect(node.disconnected).toBe(true);
    expect(gates(fake).filter((o) => !o.disconnected)).toHaveLength(3);
    expectNoClicks(fake);
  });
});

describe("clean-up", () => {
  it("stops and disconnects every node of a finished one-shot", async () => {
    const { fake, engine } = await running();
    const before = fake.nodes.length;
    expect(engine.play("uiClick")).toBe(true);
    const voiceNodes = fake.nodes.slice(before);
    expect(voiceNodes.length).toBeGreaterThan(1);
    for (const node of voiceNodes) {
      if (node instanceof FakeSourceNode) expect(node.stoppedAt).not.toBeNull();
    }
    expect(voiceNodes.some((n) => n.disconnected)).toBe(false);
    fake.advance(0.2);
    for (const node of voiceNodes) expect(node.disconnected).toBe(true);
    expectNoClicks(fake);
  });

  it("returns to the baseline node count after 100 sounds", async () => {
    const { fake, engine } = await running();
    const baseline = liveCount(fake);
    let played = 0;
    for (let i = 0; i < 100; i++) {
      if (engine.play("uiClick", { pan: i % 2 === 0 ? 0 : 0.3 })) played++;
      fake.advance(0.05);
    }
    expect(played).toBe(100);
    fake.advance(1);
    expect(liveCount(fake)).toBe(baseline);
    expectNoClicks(fake);
  });

  it("cleans up at once a voice whose synth starts no source", async () => {
    oneShotRegistry.reject = (v) => {
      v.filter("lowpass", 1500).connect(v.out);
    };
    const { fake, engine } = await running();
    const baseline = liveCount(fake);
    expect(engine.play("reject")).toBe(true);
    expect(liveCount(fake)).toBe(baseline);
  });

  it("disconnects a voice whose synth throws, and rethrows", async () => {
    oneShotRegistry.reject = (v) => {
      v.osc("sine", 300).connect(v.out);
      throw new Error("bad synth");
    };
    const { fake, engine } = await running();
    const baseline = liveCount(fake);
    expect(() => engine.play("reject")).toThrow("bad synth");
    expect(liveCount(fake)).toBe(baseline);
  });
});

describe("loops", () => {
  it("runs loops by key and stops them by key", async () => {
    loopRegistry.fry = testLoop();
    const { fake, engine } = await running();
    const baseline = liveCount(fake);
    const n0 = fake.nodes.length;
    engine.startLoop("boil", "pot:1");
    const n1 = fake.nodes.length;
    engine.startLoop("fry", "pan:2");
    const n2 = fake.nodes.length;
    const potNodes = fake.nodes.slice(n0, n1);
    const panNodes = fake.nodes.slice(n1, n2);
    expect(engine.activeLoopKeys()).toEqual(["pot:1", "pan:2"]);

    engine.startLoop("boil", "pot:1");
    expect(fake.nodes.length).toBe(n2);

    fake.advance(1);
    engine.stopLoop("pot:1");
    expect(engine.activeLoopKeys()).toEqual(["pan:2"]);
    const [potOut, panOut] = gates(fake);
    expect(potOut?.gain.events.at(-1)).toMatchObject({
      type: "setTargetAtTime",
      value: 0,
      time: 1,
    });
    expect(potOut?.gain.events.at(-1)).toHaveProperty("timeConstant", expect.closeTo(0.08 / 3, 6));
    for (const node of potNodes) {
      if (node instanceof FakeSourceNode) expect(node.stoppedAt).toBeCloseTo(1.2);
    }

    fake.advance(0.5);
    for (const node of potNodes) expect(node.disconnected).toBe(true);
    for (const node of panNodes) expect(node.disconnected).toBe(false);
    expect(panOut?.gain.events.some((e) => e.type === "setTargetAtTime")).toBe(false);

    expect(() => engine.stopLoop("nope")).not.toThrow();
    engine.startLoop("boil", "pot:3");
    engine.stopAllLoops();
    expect(engine.activeLoopKeys()).toEqual([]);
    fake.advance(0.5);
    expect(liveCount(fake)).toBe(baseline);
    expectNoClicks(fake);
  });

  it("fades a loop in over 60 ms and passes gain × level to the synth", async () => {
    const calls: SynthParams[] = [];
    loopRegistry.steam = (v, p) => {
      calls.push(p);
      return testLoop()(v, p);
    };
    const { fake, engine } = await running();
    engine.startLoop("steam", "s", { gain: 0.5, pan: -0.25 });
    expect(calls.map((p) => [p.gain, p.pitch])).toEqual([[0.11, 1]]);
    const out = only(gates(fake));
    expect(out.gain.events).toEqual([
      { type: "setValueAtTime", value: 0.0001, time: 0 },
      { type: "linearRampToValueAtTime", value: 1, time: 0.06 },
    ]);
    expect(only(fake.nodesOfKind("panner")).pan.value).toBe(-0.25);
  });

  it("ignores a loop with no synth or invalid options", async () => {
    delete loopRegistry.grill;
    const { fake, engine } = await running();
    const before = fake.nodes.length;
    engine.startLoop("grill", "g");
    engine.startLoop("boil", "b", { gain: Number.NaN });
    expect(engine.activeLoopKeys()).toEqual([]);
    expect(fake.nodes.length).toBe(before);
  });

  it("steals the oldest key when over maxLoopVoices", async () => {
    const { fake, engine } = await running({ maxLoopVoices: 2 });
    engine.startLoop("boil", "a");
    engine.startLoop("boil", "b");
    engine.startLoop("boil", "c");
    expect(engine.activeLoopKeys()).toEqual(["b", "c"]);
    const [aOut] = gates(fake);
    expect(aOut?.gain.events.at(-1)).toMatchObject({ type: "setTargetAtTime", value: 0 });
    fake.advance(0.5);
    expect(aOut?.disconnected).toBe(true);
    expect(gates(fake).filter((o) => !o.disconnected)).toHaveLength(2);
  });

  describe("low-priority floor fires", () => {
    const fire = (n: number) => `floorfire:${n},0`;

    async function withLoops(maxLoopVoices = 4) {
      loopRegistry.fire = testLoop();
      loopRegistry.wind = testLoop();
      return running({ maxLoopVoices });
    }

    it("plays at most two: a third is not started and builds nothing", async () => {
      const { fake, engine } = await withLoops(10);
      engine.startLoop("fire", fire(1));
      engine.startLoop("fire", fire(2));
      const before = fake.nodes.length;
      engine.startLoop("fire", fire(3));
      expect(engine.activeLoopKeys()).toEqual([fire(1), fire(2)]);
      expect(fake.nodes.length).toBe(before);
    });

    it("has room for another once one of the two is stopped", async () => {
      const { engine } = await withLoops(10);
      for (const n of [1, 2]) engine.startLoop("fire", fire(n));
      engine.stopLoop(fire(1));
      engine.startLoop("fire", fire(3));
      expect(engine.activeLoopKeys()).toEqual([fire(2), fire(3)]);
    });

    it("does not count the fires of stations", async () => {
      const { engine } = await withLoops(10);
      for (const key of ["fire:1", "fire:2", "fire:3", fire(1)]) engine.startLoop("fire", key);
      expect(engine.activeLoopKeys()).toEqual(["fire:1", "fire:2", "fire:3", fire(1)]);
    });

    it("never steals a loop to start: not another kind, nor another floor fire", async () => {
      const { engine } = await withLoops(3);
      for (const key of ["a", "b", fire(1)]) engine.startLoop("boil", key);
      engine.startLoop("fire", fire(2));
      expect(engine.activeLoopKeys()).toEqual(["a", "b", fire(1)]);
    });

    it("is stolen first, the earliest of them, even when other loops are older", async () => {
      const { fake, engine } = await withLoops(4);
      engine.startLoop("boil", "a");
      engine.startLoop("fire", fire(1));
      const stolen = lastGate(fake);
      engine.startLoop("fire", fire(2));
      engine.startLoop("boil", "b");
      engine.startLoop("boil", "c");
      expect(engine.activeLoopKeys()).toEqual(["a", fire(2), "b", "c"]);
      expect(isStolen(stolen)).toBe(true);
      engine.startLoop("boil", "d");
      expect(engine.activeLoopKeys()).toEqual(["a", "b", "c", "d"]);
    });

    it("never gives up the wind to a full pool", async () => {
      const { engine } = await withLoops(3);
      engine.startLoop("wind", "wind");
      for (const key of ["a", "b", "c"]) engine.startLoop("boil", key);
      expect(engine.activeLoopKeys()).toEqual(["wind", "b", "c"]);
    });

    it("does not start a loop when only the wind could make room", async () => {
      const { engine } = await withLoops(1);
      engine.startLoop("wind", "wind");
      engine.startLoop("boil", "a");
      expect(engine.activeLoopKeys()).toEqual(["wind"]);
    });

    it("ignores stopping a key that was refused or stolen", async () => {
      const { engine } = await withLoops(2);
      engine.startLoop("fire", fire(1));
      engine.startLoop("boil", "a");
      engine.startLoop("fire", fire(2)); // refused
      engine.startLoop("boil", "b"); // steals fire 1
      expect(() => {
        engine.stopLoop(fire(1));
        engine.stopLoop(fire(2));
      }).not.toThrow();
      expect(engine.activeLoopKeys()).toEqual(["a", "b"]);
    });
  });

  it("drives LoopHandle.tick from one 100 ms timer while loops run", async () => {
    const ticks: Array<[number, number]> = [];
    loopRegistry.fire = testLoop((now, until) => ticks.push([now, until]));
    const { fake, timer, engine } = await running();
    expect(timer.active).toEqual([]);
    engine.startLoop("fire", "f1");
    engine.startLoop("boil", "b1");
    expect(timer.active).toEqual([100]);
    expect(ticks).toEqual([[0, 0.2]]);
    fake.advance(0.1);
    timer.fire();
    expect(ticks.at(-1)?.[0]).toBeCloseTo(0.1);
    expect(ticks.at(-1)?.[1]).toBeCloseTo(0.3);
    engine.stopLoop("f1");
    expect(timer.active).toEqual([100]);
    timer.fire();
    expect(ticks).toHaveLength(2);
    engine.stopLoop("b1");
    expect(timer.active).toEqual([]);
    engine.startLoop("boil", "b2");
    expect(timer.active).toEqual([100]);
    engine.stopAllLoops();
    expect(timer.active).toEqual([]);
  });
});

describe("suspend and resume", () => {
  it("delegate to the context and update the state", async () => {
    const { fake, engine } = await running();
    await engine.suspend();
    expect(fake.suspendCalls).toBe(1);
    expect(engine.state).toBe("suspended");
    expect(engine.play("uiClick")).toBe(false);
    engine.startLoop("boil", "x");
    expect(engine.activeLoopKeys()).toEqual([]);
    await engine.resume();
    expect(fake.state).toBe("running");
    expect(engine.state).toBe("running");
    expect(engine.play("uiClick")).toBe(true);
  });

  it("unlock() resumes a suspended engine without a second context", async () => {
    const { harness, engine } = await running();
    await engine.suspend();
    await engine.unlock();
    expect(engine.state).toBe("running");
    expect(harness.calls).toBe(1);
  });
});

describe("dispose()", () => {
  it("stops everything, disconnects every node and closes the context once", async () => {
    const { fake, timer, engine } = await running();
    engine.play("uiClick");
    engine.startLoop("boil", "b");
    await engine.dispose();
    expect(engine.state).toBe("disposed");
    expect(fake.closeCalls).toBe(1);
    expect(fake.nodes.every((n) => n.disconnected)).toBe(true);
    for (const node of fake.nodes) {
      if (node instanceof FakeSourceNode && node.started) expect(node.stoppedAt).not.toBeNull();
    }
    expect(timer.active).toEqual([]);
    expect(engine.activeLoopKeys()).toEqual([]);
    expect(engine.play("uiClick")).toBe(false);
    engine.startLoop("boil", "c");
    expect(engine.activeLoopKeys()).toEqual([]);
    await expect(engine.dispose()).resolves.toBeUndefined();
    expect(fake.closeCalls).toBe(1);
    await engine.unlock();
    expect(engine.state).toBe("disposed");
  });

  it("before unlock creates nothing and makes unlock a no-op", async () => {
    const { harness, engine } = setup();
    await engine.dispose();
    expect(engine.state).toBe("disposed");
    await engine.unlock();
    expect(harness.calls).toBe(0);
    expect(engine.state).toBe("disposed");
  });
});

// ---------------------------------------------------------------- fix round 1

/** The gate of the voice that the last `play`/`startLoop` made. */
function lastGate(fake: FakeAudioContext): FakeGainNode {
  const gate = gates(fake).at(-1);
  expect(gate).toBeDefined();
  return gate as FakeGainNode;
}

function isStolen(gate: FakeGainNode): boolean {
  return gate.gain.events.some((e) => e.type === "setTargetAtTime");
}

describe("envelope contract", () => {
  it("two recipes on one voice leave out.gain with no automation", async () => {
    const pop = toneSound(0.08);
    const thunk = toneSound(0.12);
    oneShotRegistry.chopDone = (v, p) => {
      pop(v, p);
      thunk(v, { ...p, gain: p.gain * 0.6 });
    };
    const { fake, engine } = await running();
    expect(engine.play("chopDone")).toBe(true);
    const out = only(outs(fake));
    expect(out.gain.events).toEqual([]);
    expect(layers(fake)).toHaveLength(2);
    fake.advance(0.2);
    expect(out.disconnected).toBe(true);
    expectNoClicks(fake);
  });

  it("Voice.env refuses out.gain", async () => {
    oneShotRegistry.reject = (v) => {
      v.env(v.out.gain, [["set", 0, v.t0]]);
    };
    const { fake, engine } = await running();
    const baseline = liveCount(fake);
    expect(() => engine.play("reject")).toThrow(/out\.gain/);
    expect(liveCount(fake)).toBe(baseline);
  });
});

describe("Voice.ended", () => {
  it("a loop tick that runs after stopLoop creates nothing", async () => {
    let voice: Voice | undefined;
    let handle: LoopHandle | undefined;
    let built = 0;
    loopRegistry.fry = (v, p) => {
      voice = v;
      testLoop()(v, p);
      return (handle = {
        tick(now) {
          if (v.ended) return;
          const blip = v.osc("sine", 300);
          blip.connect(v.out);
          v.start(blip, now);
          v.stop(blip, now + 0.05);
          built++;
        },
      });
    };
    const { fake, engine } = await running();
    engine.startLoop("fry", "pan:1");
    expect(voice?.ended).toBe(false);
    expect(built).toBe(1);
    engine.stopLoop("pan:1");
    expect(voice?.ended).toBe(true);
    const before = fake.nodes.length;
    // A late tick that checks `ended` builds nothing…
    handle?.tick?.(1, 1.2);
    expect(built).toBe(1);
    // …and one that does not gets a clear error instead of a leaked node.
    expect(() => voice?.osc("sine", 300)).toThrow(/ended/);
    expect(() => voice?.gain()).toThrow(/ended/);
    expect(() => voice?.filter("lowpass", 500)).toThrow(/ended/);
    expect(() => voice?.noise("white")).toThrow(/ended/);
    expect(fake.nodes.length).toBe(before);
    fake.advance(0.5);
    expect(voice?.ended).toBe(true);
    expect(fake.nodes.length).toBe(before);
  });

  it("the engine's late tick after stopLoop creates nothing", async () => {
    let tickVoice: Voice | undefined;
    loopRegistry.fry = (v, p) => {
      tickVoice = v;
      testLoop()(v, p);
      return {
        tick(now) {
          if (v.ended) return;
          const blip = v.osc("sine", 300);
          blip.connect(v.out);
          v.start(blip, now);
          v.stop(blip, now + 0.05);
        },
      };
    };
    const { fake, timer, engine } = await running();
    engine.startLoop("fry", "a");
    engine.startLoop("boil", "keep-timer-alive");
    engine.stopLoop("a");
    const before = fake.nodes.length;
    timer.fire();
    expect(tickVoice?.ended).toBe(true);
    expect(fake.nodes.length).toBe(before);
  });
});

describe("max at once per sound", () => {
  it("steals the oldest voice of the same name and leaves other names alone", async () => {
    oneShotRegistry.chop = toneSound(1);
    oneShotRegistry.place = toneSound(1);
    const { fake, engine } = await running();
    expect(ONE_SHOT_MAX_AT_ONCE.chop).toBe(3);
    const chops: FakeGainNode[] = [];
    engine.play("place");
    const place = lastGate(fake);
    for (let i = 0; i < 3; i++) {
      fake.advance(0.1);
      expect(engine.play("chop")).toBe(true);
      chops.push(lastGate(fake));
    }
    expect(chops.some(isStolen)).toBe(false);
    fake.advance(0.1);
    expect(engine.play("chop")).toBe(true);
    expect(chops.map(isStolen)).toEqual([true, false, false]);
    expect(isStolen(place)).toBe(false);
    fake.advance(0.1);
    expect(chops[0]?.disconnected).toBe(true);
    expect(place.disconnected).toBe(false);
  });

  it("a name with limit 1 never has two live voices", async () => {
    oneShotRegistry.uiHover = toneSound(1);
    const { fake, engine } = await running();
    expect(ONE_SHOT_MAX_AT_ONCE.uiHover).toBe(1);
    const hovers: FakeGainNode[] = [];
    for (let i = 0; i < 4; i++) {
      expect(engine.play("uiHover")).toBe(true);
      hovers.push(lastGate(fake));
      expect(hovers.filter((g) => !isStolen(g) && !g.disconnected)).toHaveLength(1);
      fake.advance(0.05);
    }
  });

  it.each([
    ["walkerStep", 2],
    ["emberLand", 3],
    ["hurry", 1],
  ] as const)("%s sounds at most %i times at once", async (name, limit) => {
    oneShotRegistry[name] = toneSound(1);
    const { fake, engine } = await running();
    const played: FakeGainNode[] = [];
    for (let i = 0; i <= limit; i++) {
      fake.advance(0.1);
      expect(engine.play(name)).toBe(true);
      played.push(lastGate(fake));
    }
    expect(played.map(isStolen)).toEqual(played.map((_, i) => i === 0));
  });

  it("lists a limit for every one-shot", () => {
    for (const value of Object.values(ONE_SHOT_MAX_AT_ONCE))
      expect(value).toBeGreaterThanOrEqual(1);
    expect(Object.keys(ONE_SHOT_MAX_AT_ONCE)).toHaveLength(39);
  });
});

describe("fade scheduling", () => {
  it("holds the gate (cancelAndHoldAtTime) before setTargetAtTime when stealing", async () => {
    oneShotRegistry.orderNew = toneSound(1);
    const { fake, engine } = await running({ maxOneShotVoices: 1 });
    engine.play("orderNew");
    const first = lastGate(fake);
    fake.advance(0.5);
    engine.play("orderNew");
    expect(first.gain.events.slice(2)).toEqual([
      { type: "cancelAndHoldAtTime", time: 0.5 },
      { type: "setTargetAtTime", value: 0, time: 0.5, timeConstant: 0.005 },
    ]);
  });

  it("falls back to cancelScheduledValues + setValueAtTime without cancelAndHoldAtTime", async () => {
    oneShotRegistry.orderNew = toneSound(1);
    const harness = createFakeContext({ cancelAndHold: false });
    const engine = createAudioEngine({
      createContext: harness.createContext,
      now: () => harness.fake.currentTime * 1000,
      maxOneShotVoices: 1,
    });
    await engine.unlock();
    const fake = harness.fake;
    engine.play("orderNew");
    const first = lastGate(fake);
    expect(first.gain.cancelAndHoldAtTime).toBeUndefined();
    fake.advance(0.5);
    engine.play("orderNew");
    expect(first.gain.events.slice(2).map((e) => [e.type, e.time])).toEqual([
      ["cancelScheduledValues", 0.5],
      ["setValueAtTime", 0.5],
      ["setTargetAtTime", 0.5],
    ]);
    fake.advance(0.1);
    expect(first.disconnected).toBe(true);
  });

  it("steals a voice during its 3 ms fade-in", async () => {
    oneShotRegistry.orderNew = toneSound(1);
    oneShotRegistry.reject = toneSound(1);
    const { fake, engine } = await running({ maxOneShotVoices: 1 });
    engine.play("orderNew");
    const first = lastGate(fake);
    fake.advance(0.001);
    expect(engine.play("reject")).toBe(true);
    expect(first.gain.events).toEqual([
      { type: "setValueAtTime", value: 0, time: 0 },
      { type: "linearRampToValueAtTime", value: 1, time: 0.003 },
      { type: "cancelAndHoldAtTime", time: 0.001 },
      { type: "setTargetAtTime", value: 0, time: 0.001, timeConstant: 0.005 },
    ]);
    fake.advance(0.1);
    expect(first.disconnected).toBe(true);
    expect(lastGate(fake).disconnected).toBe(false);
  });

  it("stopLoop right after startLoop fades from the fade-in and cleans up", async () => {
    const { fake, timer, engine } = await running();
    const before = fake.nodes.length;
    engine.startLoop("boil", "b");
    engine.stopLoop("b");
    expect(engine.activeLoopKeys()).toEqual([]);
    expect(timer.active).toEqual([]);
    const gate = lastGate(fake);
    expect(gate.gain.events.map((e) => e.type)).toEqual([
      "setValueAtTime",
      "linearRampToValueAtTime",
      "cancelAndHoldAtTime",
      "setTargetAtTime",
    ]);
    const loopNodes = fake.nodes.slice(before);
    for (const node of loopNodes) {
      if (node instanceof FakeSourceNode) expect(node.stoppedAt).toBeCloseTo(0.2);
    }
    fake.advance(0.5);
    for (const node of loopNodes) expect(node.disconnected).toBe(true);
  });

  it("a stolen loop's clean-up does not remove a newer loop with the same key", async () => {
    const { fake, engine } = await running({ maxLoopVoices: 2 });
    engine.startLoop("boil", "a");
    const oldA = lastGate(fake);
    engine.startLoop("boil", "b");
    engine.startLoop("boil", "c"); // steals a
    engine.startLoop("boil", "a"); // steals b
    const newA = lastGate(fake);
    expect(engine.activeLoopKeys()).toEqual(["c", "a"]);
    fake.advance(0.5);
    expect(oldA.disconnected).toBe(true);
    expect(newA.disconnected).toBe(false);
    expect(engine.activeLoopKeys()).toEqual(["c", "a"]);
    engine.startLoop("boil", "d"); // steals c, the oldest
    expect(engine.activeLoopKeys()).toEqual(["a", "d"]);
    expect(isStolen(newA)).toBe(false);
  });

  it("a stolen one-shot's clean-up does not remove a newer pool entry", async () => {
    oneShotRegistry.orderNew = toneSound(1);
    const { fake, engine } = await running({ maxOneShotVoices: 2 });
    const g: FakeGainNode[] = [];
    for (let i = 0; i < 3; i++) {
      engine.play("orderNew");
      g.push(lastGate(fake));
      fake.advance(0.03);
    }
    expect(g.map(isStolen)).toEqual([true, false, false]);
    fake.advance(0.1); // the stolen voice ends and cleans up
    expect(g[0]?.disconnected).toBe(true);
    engine.play("orderNew");
    expect(g.map(isStolen)).toEqual([true, true, false]);
  });
});

describe("robustness", () => {
  it("one loop whose tick throws does not stop the others", async () => {
    const ticks: number[] = [];
    loopRegistry.fire = testLoop(() => {
      throw new Error("broken tick");
    });
    loopRegistry.fry = testLoop((now) => ticks.push(now));
    const { fake, timer, engine } = await running();
    expect(() => engine.startLoop("fire", "f")).not.toThrow();
    engine.startLoop("fry", "p");
    expect(engine.activeLoopKeys()).toEqual(["f", "p"]);
    fake.advance(0.1);
    expect(() => timer.fire()).not.toThrow();
    expect(ticks).toHaveLength(2);
  });

  it("unlock() resolves and stays locked when creating the context throws; a later unlock retries", async () => {
    let attempts = 0;
    const harness = createFakeContext();
    const engine = createAudioEngine({
      createContext: () => {
        attempts++;
        if (attempts === 1) throw new Error("no audio device");
        return harness.createContext();
      },
    });
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.state).toBe("locked");
    expect(engine.play("uiClick")).toBe(false);
    await engine.unlock();
    expect(attempts).toBe(2);
    expect(engine.state).toBe("running");
  });

  it("unlock() resolves and stays locked when resume() rejects", async () => {
    const fake = new FakeAudioContext();
    const realResume = fake.resume.bind(fake);
    fake.resume = () => Promise.reject(new Error("not allowed"));
    const engine = createAudioEngine({ createContext: () => fake as unknown as AudioContext });
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.state).toBe("locked");
    fake.resume = realResume;
    await engine.unlock();
    expect(engine.state).toBe("running");
  });
});
