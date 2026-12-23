import { afterEach, describe, expect, it } from "vitest";
import { createAudioEngine, loopRegistry } from "../engine";
import { createNoiseBuffers } from "../noise";
import {
  createFakeContext,
  FakeAudioContext,
  FakeBiquadFilterNode,
  FakeBufferSourceNode,
  FakeGainNode,
  type FakeNode,
  FakeOscillatorNode,
  FakeParam,
  FakeSourceNode,
} from "../testing/fake-audio-context";
import {
  checkGraphRules,
  seededRandom,
  soundEventLog,
  type SoundGraph,
} from "../testing/sound-rules";
import { expectRecipe, filterRow, type PathRow, recipeRows } from "../testing/recipe-table";
import type { LoopHandle, LoopName, LoopSynth, NoiseBuffers } from "../types";
import { createVoice, type Voice } from "../voice";
import { cookingLoops, MAX_EVENTS_PER_TICK } from "./loops";

const saved = { ...loopRegistry };
afterEach(() => {
  for (const key of Object.keys(loopRegistry)) delete loopRegistry[key as LoopName];
  Object.assign(loopRegistry, saved);
});

const LOOPS: LoopName[] = ["boil", "fry", "steam", "grill", "fire", "extinguisher", "wind"];
/** The loops with micro-events, and their gap range in ms. */
const GAPS: Array<[LoopName, number, number]> = [
  ["boil", 60, 220],
  ["fry", 80, 300],
  ["grill", 50, 250],
  ["fire", 40, 180],
];
const EVENTFUL = GAPS.map(([name]) => name);
const QUIET: LoopName[] = ["steam", "extinguisher", "wind"];

/** One micro-event as the loop asked its voice for it, with the window of the tick that made it. */
interface MicroEvent {
  when: number;
  nodes: FakeNode[];
  tickNow: number;
  tickUntil: number;
}

interface StartedLoop {
  key: string;
  voice: Voice;
  out: FakeGainNode;
  gate: FakeGainNode;
  t0: number;
  /** The handle the engine got (its tick records each window). */
  handle: LoopHandle;
  /** Nodes made by the loop synth itself (beds, filters, LFOs). */
  permanent: FakeNode[];
  events: MicroEvent[];
  noise: NoiseBuffers;
  /** What the synth drew from the injected random while it built the loop. */
  draws: number[];
}

/**
 * A running engine on a fake context (clock at 1 s) whose loop synths are the real ones, wrapped to
 * record each loop's voice, permanent nodes and micro-events (the voice the synth sees forwards to the
 * real one; only `child` is observed). `step()` moves the clock 100 ms and fires the engine's ticker.
 */
async function rig(random: () => number = seededRandom(1)) {
  const harness = createFakeContext();
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  const timer = {
    set(fn: () => void) {
      timers.set(nextTimer, fn);
      return nextTimer++;
    },
    clear(id: number) {
      timers.delete(id);
    },
  };
  const engine = createAudioEngine({
    createContext: harness.createContext,
    now: () => 0,
    timer,
    random,
  });
  await engine.unlock();
  const fake = harness.fake;
  fake.advance(1);
  const loops = new Map<string, StartedLoop>();
  let pendingKey = "";
  let window: [number, number] = [Number.NaN, Number.NaN];
  for (const name of LOOPS) {
    const real = saved[name] as LoopSynth;
    loopRegistry[name] = (v, p) => {
      const wrapped = Object.create(v) as Voice;
      const out = v.out as unknown as FakeGainNode;
      const entry: StartedLoop = {
        key: pendingKey,
        voice: v,
        out,
        gate: out.connections[0] as FakeGainNode,
        t0: v.t0,
        handle: {},
        permanent: [],
        events: [],
        noise: p.noise,
        draws: [],
      };
      wrapped.child = (when, build, r) => {
        const first = fake.nodes.length;
        v.child(when, build, r);
        entry.events.push({
          when,
          nodes: fake.nodes.slice(first),
          tickNow: window[0],
          tickUntil: window[1],
        });
      };
      const first = fake.nodes.length;
      let building = true;
      const random = () => {
        const x = p.random();
        if (building) entry.draws.push(x);
        return x;
      };
      const handle = real(wrapped, { ...p, random });
      building = false;
      entry.permanent = fake.nodes.slice(first);
      const tick = handle.tick?.bind(handle);
      if (tick) {
        entry.handle = {
          tick(now, until) {
            window = [now, until];
            tick(now, until);
          },
        };
      }
      loops.set(entry.key, entry);
      return entry.handle;
    };
  }
  return {
    fake,
    engine,
    timers,
    start(name: LoopName, key: string = name): StartedLoop {
      pendingKey = key;
      engine.startLoop(name, key);
      const entry = loops.get(key);
      if (!entry) throw new Error(`loop ${key} did not start`);
      return entry;
    },
    step(seconds = 0.1) {
      fake.advance(seconds);
      for (const fn of [...timers.values()]) fn();
    },
    live: () => fake.nodes.filter((n) => !n.disconnected).length,
  };
}

function graphOf(l: StartedLoop): SoundGraph {
  const synthNodes = [...l.permanent, ...l.events.flatMap((e) => e.nodes)];
  return {
    nodes: [l.out, l.gate, ...synthNodes],
    synthNodes,
    out: l.out,
    outAssignmentsAtStart: 0,
    t0: l.t0,
  };
}

/** Everything observable about a loop: its permanent nodes, then each event's time and nodes. */
function loopLog(l: StartedLoop): unknown[] {
  return [
    soundEventLog({ nodes: l.permanent }),
    l.events.map((e) => [e.when, soundEventLog({ nodes: e.nodes })]),
  ];
}

const gapsOf = (l: StartedLoop) =>
  l.events.slice(1).map((e, i) => e.when - (l.events[i] as MicroEvent).when);

/** Drives a handle directly with 100 ms steps and 200 ms windows, without moving the context clock. */
function drive(l: StartedLoop, seconds: number, from = l.t0): number {
  let now = from;
  for (let i = 0; i < Math.round(seconds / 0.1); i++) {
    l.handle.tick?.(now, now + 0.2);
    now += 0.1;
  }
  return now;
}

/** How many LFOs each loop has. */
const LFO_COUNT: Record<LoopName, number> = {
  boil: 0,
  fry: 1,
  steam: 2,
  grill: 0,
  fire: 3,
  extinguisher: 2,
  wind: 2,
};

/** The loop's LFO oscillators (oscillators made by the synth itself). */
const lfosOf = (l: StartedLoop) =>
  l.permanent.filter((n): n is FakeOscillatorNode => n instanceof FakeOscillatorNode);

describe.each(LOOPS)("%s loop", (name) => {
  it("starts a sustained looping noise bed with a fade-in of at least 60 ms", async () => {
    const r = await rig();
    const l = r.start(name);
    const beds = l.permanent.filter(
      (n): n is FakeBufferSourceNode => n instanceof FakeBufferSourceNode,
    );
    expect(beds.length).toBeGreaterThan(0);
    for (const b of beds) {
      expect(b.loop).toBe(true);
      expect(b.startedAt).toBe(l.t0);
      expect(b.stoppedAt).toBeNull();
    }
    const [set, ramp] = l.gate.gain.events;
    expect(set).toMatchObject({ type: "setValueAtTime", value: 0.0001, time: l.t0 });
    expect(ramp?.type).toBe("linearRampToValueAtTime");
    expect((ramp?.time ?? 0) - l.t0).toBeGreaterThanOrEqual(0.06 - 1e-9);
  });

  it("obeys the graph rules over 3 s of ticking (time-aware summed peak, LFOs reach out)", async () => {
    const r = await rig();
    const l = r.start(name);
    for (let i = 0; i < 30; i++) r.step();
    checkGraphRules(graphOf(l));
  });

  it("keeps every lowpass and bandpass centre, LFO swing included, at or under 8 kHz (fire 6 kHz)", async () => {
    const r = await rig();
    const l = r.start(name);
    for (let i = 0; i < 10; i++) r.step();
    const limit = name === "fire" ? 6000 : 8000;
    const nodes = graphOf(l).synthNodes;
    const depthInto = (param: FakeParam) =>
      nodes
        .filter((n) => n.connections.includes(param))
        .reduce((sum, n) => sum + (n instanceof FakeGainNode ? Math.abs(n.gain.value) : 1), 0);
    const filters = nodes.filter(
      (n): n is FakeBiquadFilterNode =>
        n instanceof FakeBiquadFilterNode && (n.type === "lowpass" || n.type === "bandpass"),
    );
    expect(filters.length).toBeGreaterThan(0);
    for (const f of filters) {
      const values = [
        f.frequency.value,
        ...f.frequency.events.map((e) => ("value" in e ? e.value : 0)),
      ];
      expect(Math.max(...values) + depthInto(f.frequency)).toBeLessThanOrEqual(limit);
    }
  });

  it("repeats exactly for the same seed and differs for another", async () => {
    const run = async (seed: number) => {
      const r = await rig(seededRandom(seed));
      const l = r.start(name);
      for (let i = 0; i < 20; i++) r.step();
      return loopLog(l);
    };
    expect(await run(5)).toEqual(await run(5));
    expect(await run(5)).not.toEqual(await run(6));
  });

  it("starts each LFO with the loop, at a true phase drawn from the loop's own random stream", async () => {
    const r = await rig();
    const l = r.start(name);
    const lfos = lfosOf(l);
    expect(lfos.length).toBe(LFO_COUNT[name]);
    // The synth draws exactly one number from the injected random: the seed of its own stream.
    expect(l.draws).toHaveLength(1);
    const stream = seededRandom(Math.floor((l.draws[0] as number) * 2 ** 32));
    for (const o of lfos) {
      expect(o.startedAt).toBe(l.t0);
      const wave = o.periodicWave;
      expect(o.type).toBe("custom");
      expect(wave?.disableNormalization).toBe(true);
      const phase = 2 * Math.PI * stream();
      expect(wave?.real).toEqual([0, expect.closeTo(Math.sin(phase), 12)]);
      expect(wave?.imag).toEqual([0, expect.closeTo(Math.cos(phase), 12)]);
    }
  });

  it("two instances started in the same frame get different noise offsets and LFO phases", async () => {
    const r = await rig();
    const a = r.start(name, "a");
    const b = r.start(name, "b");
    expect(a.t0).toBe(b.t0);
    const offsets = (l: StartedLoop) =>
      l.permanent
        .filter((n) => n instanceof FakeBufferSourceNode)
        .map((n) => (n as FakeBufferSourceNode).offset);
    expect(offsets(a)).not.toEqual(offsets(b));
    const phases = (l: StartedLoop) => lfosOf(l).map((o) => o.periodicWave?.real[1]);
    if (LFO_COUNT[name] > 0) expect(phases(a)).not.toEqual(phases(b));
  });

  it("stopLoop fades out without a click, stops everything, and later ticks create nothing", async () => {
    const r = await rig();
    const l = r.start(name);
    for (let i = 0; i < 10; i++) r.step();
    const now = r.fake.currentTime;
    r.engine.stopLoop(name);
    expect(l.gate.gain.events.slice(-2)).toEqual([
      { type: "cancelAndHoldAtTime", time: now },
      { type: "setTargetAtTime", value: 0, time: now, timeConstant: expect.closeTo(0.08 / 3, 9) },
    ]);
    expect(l.voice.ended).toBe(true);
    const nodes = graphOf(l).nodes;
    for (const n of nodes) {
      if (n instanceof FakeSourceNode && n.started) {
        expect(n.stoppedAt).not.toBeNull();
        expect(n.stoppedAt as number).toBeLessThanOrEqual(now + 0.2 + 1e-9);
        expect(n.stoppedAt as number).toBeGreaterThanOrEqual(n.startedAt as number);
      }
    }
    const events = l.events.length;
    const created = r.fake.nodes.length;
    expect(() => l.handle.tick?.(now, now + 1)).not.toThrow();
    r.step();
    expect(l.events).toHaveLength(events);
    expect(r.fake.nodes).toHaveLength(created);
    r.step(0.5);
    expect(nodes.every((n) => n.disconnected)).toBe(true);
    expect(r.timers.size).toBe(0);
  });

  it("keeps fewer than 60 live nodes over 60 s of ticking", async () => {
    const r = await rig();
    r.start(name);
    let max = 0;
    for (let i = 0; i < 600; i++) {
      r.step();
      max = Math.max(max, r.live());
    }
    expect(max).toBeLessThan(60);
  });
});

describe("micro-events", () => {
  it.each(EVENTFUL)("%s: repeated tick(now, now + 0.1) creates child events", async (name) => {
    const r = await rig();
    const l = r.start(name);
    const before = l.events.length;
    let now = l.t0 + 0.2;
    for (let i = 0; i < 20; i++) {
      l.handle.tick?.(now, now + 0.1);
      now += 0.1;
    }
    expect(l.events.length).toBeGreaterThan(before);
  });

  it.each(QUIET)("%s: no tick and no child events", async (name) => {
    const r = await rig();
    const l = r.start(name);
    expect(l.handle.tick).toBeUndefined();
    for (let i = 0; i < 20; i++) r.step();
    expect(l.events).toEqual([]);
  });

  it("boil: the first 50 bubbles are 60-220 ms apart at 180-450 Hz", async () => {
    const r = await rig(seededRandom(3));
    const l = r.start("boil");
    drive(l, 12);
    const first = l.events.slice(0, 50);
    expect(first).toHaveLength(50);
    for (const gap of gapsOf({ ...l, events: first })) {
      expect(gap).toBeGreaterThanOrEqual(0.06 - 1e-9);
      expect(gap).toBeLessThanOrEqual(0.22 + 1e-9);
    }
    for (const e of first) {
      const osc = e.nodes.find((n): n is FakeOscillatorNode => n instanceof FakeOscillatorNode);
      expect(osc?.frequency.value).toBeGreaterThanOrEqual(180);
      expect(osc?.frequency.value).toBeLessThanOrEqual(450);
    }
  });

  it.each(GAPS)("%s: gaps stay within %i-%i ms", async (name, min, max) => {
    const r = await rig(seededRandom(4));
    const l = r.start(name);
    drive(l, 30);
    expect(l.events.length).toBeGreaterThan(50);
    for (const gap of gapsOf(l)) {
      expect(gap).toBeGreaterThanOrEqual(min / 1000 - 1e-9);
      expect(gap).toBeLessThanOrEqual(max / 1000 + 1e-9);
    }
  });

  it("grill: about one tick in six is a snap (600 events)", async () => {
    const r = await rig(seededRandom(8));
    const l = r.start("grill");
    drive(l, 100);
    const events = l.events.slice(0, 600);
    expect(events).toHaveLength(600);
    const snaps = events.filter((e) => e.nodes.some((n) => n instanceof FakeOscillatorNode)).length;
    expect(Math.abs(snaps / 600 - 1 / 6)).toBeLessThanOrEqual(0.05);
  });

  it.each(GAPS)(
    "%s: the event rate over 120 s matches the mean gap within 5%%",
    async (name, min, max) => {
      const r = await rig(seededRandom(9));
      const l = r.start(name);
      const end = drive(l, 120, l.t0);
      const counted = l.events.filter((e) => e.when < end).length;
      const expected = (end - l.t0) / ((min + max) / 2000);
      expect(Math.abs(counted / expected - 1)).toBeLessThan(0.05);
    },
  );

  it.each(EVENTFUL)(
    "%s: events start inside their tick's window, never in the past, never twice",
    async (name) => {
      const r = await rig(seededRandom(10));
      const l = r.start(name);
      const windows = seededRandom(11);
      let now = l.t0;
      for (let i = 0; i < 300; i++) {
        const until = now + 0.05 + 0.35 * windows();
        l.handle.tick?.(now, until);
        if (windows() < 0.3) l.handle.tick?.(now, until); // the same window again
        if (windows() < 0.3) l.handle.tick?.(now + 0.01, until - 0.01); // a window inside it
        now += 0.03 + 0.1 * windows();
      }
      expect(l.events.length).toBeGreaterThan(100);
      for (const e of l.events) {
        expect(e.when).toBeGreaterThanOrEqual(e.tickNow);
        expect(e.when).toBeLessThan(e.tickUntil);
      }
      const whens = l.events.map((e) => e.when);
      for (let i = 1; i < whens.length; i++)
        expect(whens[i]).toBeGreaterThan(whens[i - 1] as number);
    },
  );

  it.each(EVENTFUL)(
    "%s: a 10 s window after the tab slept creates at most 12 events, none in the past",
    async (name) => {
      const r = await rig(seededRandom(12));
      const l = r.start(name);
      const now = drive(l, 1) + 10;
      const before = l.events.length;
      l.handle.tick?.(now, now + 10);
      const burst = l.events.slice(before);
      expect(MAX_EVENTS_PER_TICK).toBe(12);
      expect(burst.length).toBeGreaterThan(0);
      expect(burst.length).toBeLessThanOrEqual(12);
      for (const e of burst) expect(e.when).toBeGreaterThanOrEqual(now);
      // The engine's next window carries on from the cursor without another burst.
      const after = l.events.length;
      l.handle.tick?.(now + 0.1, now + 0.3);
      expect(l.events.length - after).toBeLessThanOrEqual(12);
    },
  );

  it("fire: over 2 simulated minutes, live and tracked nodes stay bounded at every step", async () => {
    // The real fire synth on a voice of its own, so the voice's own accounting can be read each step.
    const fake = new FakeAudioContext();
    await fake.resume();
    const ctx = fake as unknown as AudioContext;
    const random = seededRandom(13);
    const noise = createNoiseBuffers(ctx, random);
    const control = createVoice({
      ctx,
      destination: ctx.destination,
      pan: 0,
      noise,
      random,
      fadeIn: { floor: 0.0001, seconds: 0.06 },
      onCleanup: () => {},
    });
    const handle = cookingLoops.fire(control.voice, {
      random,
      pitch: 1,
      gain: 0.45,
      noise,
      counter: 0,
    });
    // out, gate, bed, low-pass, roar gain and three LFOs with their scaling gains.
    expect(control.trackedNodes).toBe(11);
    const live = () => fake.nodes.filter((n) => !n.disconnected).length;
    // The 200 ms lookahead holds at most 5 crackles of 4 nodes (gaps of 40 ms or more), plus one ending.
    for (let step = 0; step < 1200; step++) {
      const now = fake.currentTime;
      handle.tick?.(now, now + 0.2);
      fake.advance(0.1);
      expect(live()).toBeLessThan(60);
      expect(control.trackedNodes).toBeLessThanOrEqual(11 + 6 * 4);
    }
    expect((fake.nodes.length - 11) / 4).toBeGreaterThan(1000);
  });
});

describe("independence", () => {
  /** Two boils and a fry; `stopAt` stops the first boil after that many steps (or never). */
  async function scenario(stopAt: number | null) {
    const r = await rig(seededRandom(21));
    const a = r.start("boil", "a");
    const b = r.start("boil", "b");
    const c = r.start("fry", "c");
    for (let i = 0; i < 50; i++) {
      if (i === stopAt) r.engine.stopLoop("a");
      r.step();
    }
    return { a, b, c };
  }

  it("stopping one loop changes nothing in the schedule or nodes of the others", async () => {
    const stopped = await scenario(10);
    const running = await scenario(null);
    expect(stopped.a.events.length).toBeLessThan(running.a.events.length);
    expect(loopLog(stopped.b)).toEqual(loopLog(running.b));
    expect(loopLog(stopped.c)).toEqual(loopLog(running.c));
    expect(stopped.b.permanent.some((n) => n.disconnected)).toBe(false);
    expect(stopped.c.permanent.some((n) => n.disconnected)).toBe(false);
  });

  it("two loops of the same name have different schedules", async () => {
    const { b, a } = await scenario(null);
    expect(a.events.map((e) => e.when)).not.toEqual(b.events.map((e) => e.when));
  });
});

// ------------------------------------------------------------------ the loop table, pinned

/** Each loop's permanent graph at gain 1 (literal levels: the table level times the recipe's share). */
const STRUCTURE: Array<[LoopName, PathRow[]]> = [
  [
    "boil",
    [
      {
        source: "brown",
        loop: true,
        start: 0,
        stop: null,
        nodes: [filterRow("lowpass", 500), { node: "gain", value: 0.3 * 0.4 }],
      },
    ],
  ],
  [
    "fry",
    [
      {
        source: "white",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          filterRow("highpass", 3000),
          filterRow("lowpass", 7500),
          { node: "gain", value: 0.3 * 0.35, lfo: [{ rate: 3.1, depth: 0.3 * 0.35 * 0.25 }] },
        ],
      },
    ],
  ],
  [
    "steam",
    [
      {
        source: "pink",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          filterRow("bandpass", 2800, 0.5),
          filterRow("lowpass", 6000),
          { node: "gain", value: 0.6 },
          { node: "gain", value: 0.22, lfo: [{ rate: 0.7, depth: 0.22 * 0.3 }] },
        ],
      },
      {
        source: "pink",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          { ...filterRow("lowpass", 2500), lfo: [{ rate: 0.4, depth: 700 }] },
          { node: "gain", value: 0.4 },
          { node: "gain", value: 0.22, lfo: [{ rate: 0.7, depth: 0.22 * 0.3 }] },
        ],
      },
    ],
  ],
  [
    "grill",
    [
      {
        source: "brown",
        loop: true,
        start: 0,
        stop: null,
        nodes: [filterRow("lowpass", 400), { node: "gain", value: 0.28 * 0.15 }],
      },
    ],
  ],
  [
    "fire",
    [
      {
        source: "brown",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          { ...filterRow("lowpass", 900), lfo: [{ rate: 0.5, depth: 200 }] },
          {
            node: "gain",
            value: 0.45 * 0.5,
            lfo: [
              { rate: 5, depth: 0.45 * 0.5 * 0.175 },
              { rate: 8.3, depth: 0.45 * 0.5 * 0.175 },
            ],
          },
        ],
      },
    ],
  ],
  [
    "extinguisher",
    [
      {
        source: "white",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          { ...filterRow("bandpass", 5000, 0.6), lfo: [{ rate: 0.3, depth: 500 }] },
          filterRow("lowpass", 8000),
          { node: "gain", value: 0.6 },
          { node: "gain", value: 0.3, lfo: [{ rate: 14, depth: 0.3 * 0.1 }] },
        ],
      },
      {
        source: "pink",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          filterRow("lowpass", 2500),
          { node: "gain", value: 0.4 },
          { node: "gain", value: 0.3, lfo: [{ rate: 14, depth: 0.3 * 0.1 }] },
        ],
      },
    ],
  ],
  [
    // The Sky Balloons' wind, at its level of 0.12.
    "wind",
    [
      {
        source: "pink",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          { ...filterRow("bandpass", 500, 0.7), lfo: [{ rate: 0.13, depth: 220 }] },
          { node: "gain", value: 0.7 },
          { node: "gain", value: 0.12, lfo: [{ rate: 0.21, depth: 0.12 * 0.3 }] },
        ],
      },
      {
        source: "brown",
        loop: true,
        start: 0,
        stop: null,
        nodes: [
          filterRow("lowpass", 350),
          { node: "gain", value: 0.3 },
          { node: "gain", value: 0.12, lfo: [{ rate: 0.21, depth: 0.12 * 0.3 }] },
        ],
      },
    ],
  ],
];

type Range = readonly [min: number, max: number];

/** One path of a micro-event, as ranges: each event must fall inside, and the events must span them. */
interface EventPathRange {
  source: PathRow["source"];
  /** Oscillators: the start frequency. */
  freq?: Range;
  /** Oscillators that glide: end over start. */
  sweepRatio?: number;
  sweepMs?: Range;
  filters: ReadonlyArray<{ node: BiquadFilterType; value: Range; q: number }>;
  /** The layer's peak at gain 1. */
  peak: Range;
  /** From the event's start to its envelope's floor. */
  lengthMs: Range;
}

/** Each loop's micro-event variants at gain 1 (grill: a crack, or one in six a snap). */
const EVENTS: Array<[LoopName, EventPathRange[][]]> = [
  [
    "boil",
    [
      [
        {
          source: "sine",
          freq: [180, 450],
          sweepRatio: 1.8,
          sweepMs: [45 * 0.6, 45 * 1.4],
          filters: [],
          peak: [0.3 * 0.35 * 0.5, 0.3 * 0.35 * 1.5],
          lengthMs: [3 + 45, 3 + 45],
        },
      ],
    ],
  ],
  [
    "fry",
    [
      [
        {
          source: "white",
          filters: [{ node: "bandpass", value: [4500 * 0.7, 4500 * 1.3], q: 3 }],
          peak: [0.3 * 0.4 * 0.5, 0.3 * 0.4 * 1.5],
          lengthMs: [6, 6],
        },
      ],
    ],
  ],
  [
    "grill",
    [
      [
        {
          source: "white",
          filters: [{ node: "bandpass", value: [2500 * 0.5, 2500 * 1.5], q: 2 }],
          peak: [0.28 * 0.5 * 0.4, 0.28 * 0.5 * 1.6],
          lengthMs: [4, 8],
        },
      ],
      [
        {
          source: "triangle",
          freq: [180, 180],
          filters: [{ node: "lowpass", value: [8000, 8000], q: 1 }],
          peak: [0.28 * 0.35, 0.28 * 0.35],
          lengthMs: [8, 8],
        },
        {
          source: "white",
          filters: [{ node: "bandpass", value: [2500 * 0.5, 2500 * 1.5], q: 2 }],
          peak: [0.28 * 0.35, 0.28 * 0.35],
          lengthMs: [8, 8],
        },
      ],
    ],
  ],
  [
    "fire",
    [
      [
        {
          source: "white",
          filters: [
            { node: "bandpass", value: [1800 * 0.5, 1800 * 1.5], q: 1.5 },
            { node: "lowpass", value: [6000, 6000], q: 1 },
          ],
          peak: [0.45 * 0.55 * 0.4, 0.45 * 0.55 * 1.6],
          lengthMs: [4, 12],
        },
      ],
    ],
  ],
];

const first = (param: PathRow["freq"]): number =>
  typeof param === "number" ? param : ((param?.[0]?.[1] as number) ?? Number.NaN);

/** The measurable values of one event path (times relative to the event's start). */
function measure(row: PathRow) {
  const layer = row.nodes.at(-1);
  const env = layer && typeof layer.value !== "number" ? layer.value : [];
  const glide = typeof row.freq === "object" ? row.freq : undefined;
  return {
    source: row.source,
    freq: row.freq === undefined ? undefined : first(row.freq),
    sweepRatio: glide ? (glide[1]?.[1] as number) / (glide[0]?.[1] as number) : undefined,
    sweepMs: glide ? ((glide[1]?.[2] as number) - (glide[0]?.[2] as number)) * 1000 : undefined,
    filters: row.nodes.slice(0, -1).map((n) => ({ node: n.node, value: first(n.value), q: n.q })),
    peak: Math.max(...env.map((e) => e[1])),
    lengthMs: (env.find((e) => e[0] === "exp")?.[2] ?? Number.NaN) * 1000,
  };
}

const EPS = 1e-6;
const within = (x: number | undefined, [lo, hi]: Range) =>
  x !== undefined &&
  x >= lo - EPS * Math.max(1, Math.abs(lo)) &&
  x <= hi + EPS * Math.max(1, Math.abs(hi));

describe("the loop table", () => {
  it.each(STRUCTURE)(
    "%s: its permanent graph matches the recipe row by row",
    async (name, rows) => {
      const r = await rig();
      const l = r.start(name);
      expectRecipe(graphOf({ ...l, events: [] }), l.noise, rows);
    },
  );

  it.each(EVENTS)(
    "%s: its micro-events match the recipe's values and span its ranges",
    async (name, variants) => {
      const r = await rig(seededRandom(31));
      const l = r.start(name);
      drive(l, 120);
      expect(l.events.length).toBeGreaterThan(500);
      /** Per variant, per path, the observed min and max of each ranged field. */
      const seen = variants.map((paths) => paths.map(() => new Map<string, number[]>()));
      const note = (v: number, p: number, field: string, x: number) => {
        const m = seen[v]?.[p] as Map<string, number[]>;
        m.set(field, [...(m.get(field) ?? []), x]);
      };
      for (const e of l.events) {
        const rows = recipeRows(
          { nodes: e.nodes, synthNodes: e.nodes, out: l.out, outAssignmentsAtStart: 0, t0: e.when },
          l.noise,
        ).map(measure);
        const v = variants.findIndex(
          (paths) => paths.map((x) => x.source).join() === rows.map((x) => x.source).join(),
        );
        expect(v, `an event of ${rows.map((x) => x.source).join("+")}`).toBeGreaterThanOrEqual(0);
        (variants[v] as EventPathRange[]).forEach((want, p) => {
          const got = rows[p] as ReturnType<typeof measure>;
          const check = (field: string, x: number | undefined, range: Range) => {
            expect(within(x, range), `${name} ${field} ${x} not in ${range.join("..")}`).toBe(true);
            note(v, p, field, x as number);
          };
          if (want.freq) check("freq", got.freq, want.freq);
          if (want.sweepRatio !== undefined)
            check("sweepRatio", got.sweepRatio, [want.sweepRatio, want.sweepRatio]);
          if (want.sweepMs) check("sweepMs", got.sweepMs, want.sweepMs);
          expect(got.filters.map((f) => [f.node, f.q])).toEqual(
            want.filters.map((f) => [f.node, f.q]),
          );
          want.filters.forEach((f, i) => check(`filter ${i}`, got.filters[i]?.value, f.value));
          check("peak", got.peak, want.peak);
          check("lengthMs", got.lengthMs, want.lengthMs);
        });
      }
      // The events span every range: the extremes come within 10% of its ends.
      variants.forEach((paths, v) =>
        paths.forEach((want, p) => {
          const ranges: Array<[string, Range | undefined]> = [
            ["freq", want.freq],
            ["sweepMs", want.sweepMs],
            ...want.filters.map((f, i): [string, Range] => [`filter ${i}`, f.value]),
            ["peak", want.peak],
            ["lengthMs", want.lengthMs],
          ];
          for (const [field, range] of ranges) {
            if (!range || range[0] === range[1]) continue;
            const xs = seen[v]?.[p]?.get(field) ?? [];
            const slack = 0.1 * (range[1] - range[0]);
            expect(Math.min(...xs), `${name} ${field} low end`).toBeLessThanOrEqual(
              range[0] + slack,
            );
            expect(Math.max(...xs), `${name} ${field} high end`).toBeGreaterThanOrEqual(
              range[1] - slack,
            );
          }
        }),
      );
    },
  );
});
