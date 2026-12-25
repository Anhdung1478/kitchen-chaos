import { describe, expect, it } from "vitest";
import { createAudioEngine } from "../engine";
import { createNoiseBuffers } from "../noise";
import {
  createFakeContext,
  FakeAudioContext,
  FakeBiquadFilterNode,
  FakeBufferSourceNode,
  FakeGainNode,
  FakeNode,
  FakeOscillatorNode,
  FakeSourceNode,
} from "../testing/fake-audio-context";
import { checkGraphRules, layerOfSource, peakOf, seededRandom } from "../testing/sound-rules";
import { createVoice, type VoiceControl } from "../voice";
import { VELOCITY_SPREAD } from "./instruments";
import { createSequencer } from "./sequencer";

// ---------------------------------------------------------------- literal tables

/** Seconds per beat at 108 and 150 BPM; one pass is 32 beats. */
const SPB = 60 / 108;
const SPB_FINAL = 60 / 150;
const PASS = 32;
/** The scheduler's tick and window. */
const TICK = 0.025;
const AHEAD = 0.15;
/** Melody notes move by up to 8 ms. */
const HUMANISE = 0.008;
/** Bar 1 of the melody: [beat, Hz] (A4 C5 F5 E5 C5 A4). */
const BAR1_MELODY: Array<[number, number]> = [
  [0, 440],
  [0.5, 523.2511],
  [1, 698.4565],
  [2, 659.2551],
  [2.5, 523.2511],
  [3, 440],
];
/** Fmaj7 (A3 C4 E4): each chord note is three triangles at f, f x 1.004 and f x 0.996. */
const FMAJ7_HZ = [220, 261.6256, 329.6276];
/** The mix factor and each part's peak (the plan's table) and layer shares. */
const MIX = 0.8;
const PEAKS = {
  kick: 0.3 * MIX,
  /** The extra final-mode kicks, on beats 2 and 4. */
  kickExtra: 0.2 * MIX,
  snare: 0.07 * MIX,
  hatLoud: 0.05 * MIX,
  hatSoft: 0.03 * MIX,
  shaker: 0.045 * MIX,
  bassEnvelope: 0.28 * MIX,
  bassShares: [0.625, 0.375],
  padEnvelope: 0.05 * MIX,
  padShare: 1 / 3,
  /** Fundamental of a melody note at velocity 1: 0.2 x 0.8 / (1 + 0.25 + 0.08). */
  melody: (0.2 * MIX) / 1.33,
};

// ---------------------------------------------------------------- helpers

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

function setup(random: () => number = seededRandom(1), options: { cancelAndHold?: boolean } = {}) {
  const fake = new FakeAudioContext(options);
  fake.state = "running";
  const ctx = fake as unknown as AudioContext;
  const bus = fake.createGain();
  const timer = manualTimer();
  const voices: VoiceControl[] = [];
  const seq = createSequencer({
    ctx,
    out: bus as unknown as AudioNode,
    noise: createNoiseBuffers(ctx, seededRandom(3)),
    timer,
    random,
    createVoice: (s) => {
      const control = createVoice(s);
      voices.push(control);
      return control;
    },
  });
  return { fake, bus, timer, seq, voices };
}

/** Like the browser: the clock moves 25 ms, then the timer fires. `onTick` sees the nodes each tick made. */
function run(
  fake: FakeAudioContext,
  timer: ManualTimer,
  seconds: number,
  onTick?: (made: FakeNode[], now: number) => void,
): void {
  const ticks = Math.round(seconds / TICK);
  for (let i = 0; i < ticks; i++) {
    fake.advance(TICK);
    const before = fake.nodes.length;
    timer.fire();
    onTick?.(fake.nodes.slice(before), fake.currentTime);
  }
}

/** The first filter downstream of a source, which tells the parts apart. */
function firstFilter(node: FakeNode): FakeBiquadFilterNode | undefined {
  const queue = [node];
  while (queue.length > 0) {
    const next = queue.shift() as FakeNode;
    if (next instanceof FakeBiquadFilterNode) return next;
    for (const c of next.connections) if (c instanceof FakeNode) queue.push(c);
  }
  return undefined;
}

type Part = "melody" | "pad" | "bass" | "kick" | "snare" | "hat";

/** Which part a source belongs to, from its wave and first filter (literal recipe values). */
function partOf(src: FakeSourceNode): Part {
  const filter = firstFilter(src);
  if (src instanceof FakeBufferSourceNode) return filter?.type === "highpass" ? "hat" : "snare";
  const osc = src as FakeOscillatorNode;
  if (!filter) return "kick";
  if (filter.frequency.value === 4500) return "melody";
  if (filter.frequency.value === 600) return "bass";
  return osc.type === "triangle" ? "pad" : "melody";
}

const sources = (nodes: readonly FakeNode[]) =>
  nodes.filter((n): n is FakeSourceNode => n instanceof FakeSourceNode);
const ofPart = (nodes: readonly FakeNode[], part: Part) =>
  sources(nodes).filter((s) => partOf(s) === part);
const startsOf = (nodes: readonly FakeNode[], part: Part) =>
  ofPart(nodes, part).map((s) => s.startedAt as number);
/** Melody fundamentals: the melody oscillators whose layer is the loudest of their note. */
const melodyNotes = (nodes: readonly FakeNode[]) =>
  ofPart(nodes, "melody").filter(
    (s) =>
      (s as FakeOscillatorNode).type === "sine" && peakOf(layerOfSource(s) as FakeGainNode) > 0.05,
  ) as FakeOscillatorNode[];
const connected = (fake: FakeAudioContext) => fake.nodes.filter((n) => !n.disconnected).length;
/** The fader: the gain the music voice feeds, connected to the bus. */
const fadersOf = (fake: FakeAudioContext, bus: FakeNode) =>
  fake.nodes.filter(
    (n): n is FakeGainNode => n instanceof FakeGainNode && n.connections.includes(bus),
  );

// ---------------------------------------------------------------- the sequencer

describe("scheduling on the audio clock", () => {
  it("plays each event at beat x 60/108 (within 1 ms), never more than 150 ms ahead", () => {
    const { fake, timer, seq } = setup();
    seq.start();
    expect(timer.active).toEqual([25]);
    run(fake, timer, 4, (made, now) => {
      for (const s of sources(made)) {
        const slack = partOf(s) === "melody" ? HUMANISE : 0;
        expect(s.startedAt as number).toBeLessThan(now + AHEAD + slack + 1e-9);
        expect(s.startedAt as number).toBeGreaterThanOrEqual(now);
      }
    });
    const near = (a: number[], b: number[], tol: number) => {
      expect(a).toHaveLength(b.length);
      a.forEach((x, i) => expect(Math.abs(x - (b[i] as number))).toBeLessThan(tol));
    };
    near(
      startsOf(fake.nodes, "kick"),
      [0, 2, 4, 6].map((b) => b * SPB),
      0.001,
    );
    near(
      startsOf(fake.nodes, "snare"),
      [1, 3, 5, 7].map((b) => b * SPB),
      0.001,
    );
    near(
      startsOf(fake.nodes, "hat"),
      [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5].map((b) => b * SPB),
      0.001,
    );
    const melody = melodyNotes(fake.nodes).slice(0, 6);
    melody.forEach((o, i) => {
      const [beat, hz] = BAR1_MELODY[i] as [number, number];
      expect(Math.abs((o.startedAt as number) - beat * SPB)).toBeLessThanOrEqual(HUMANISE + 1e-9);
      expect(o.frequency.value).toBeCloseTo(hz, 3);
    });
    const pad = ofPart(fake.nodes, "pad").filter((s) => s.startedAt === 0);
    expect(pad).toHaveLength(9);
    const padHz = pad.map((s) => (s as FakeOscillatorNode).frequency.value).sort((a, b) => a - b);
    const expected = FMAJ7_HZ.flatMap((f) => [f * 0.996, f, f * 1.004]);
    padHz.forEach((f, i) => expect(f).toBeCloseTo(expected[i] as number, 3));
  });

  it("wraps after 32 beats: bar 1 comes again, and bars 5-6 of the melody go up an octave", () => {
    const { fake, timer, seq } = setup();
    seq.start();
    run(fake, timer, 2 * PASS * SPB + 0.5);
    const kicks = startsOf(fake.nodes, "kick");
    expect(kicks).toHaveLength(33);
    expect(kicks[16]).toBeCloseTo(PASS * SPB, 9);
    expect(startsOf(fake.nodes, "pad").filter((t) => Math.abs(t - PASS * SPB) < 1e-9)).toHaveLength(
      9,
    );
    // Beat 16 is F5 on pass 0 and F6 on pass 1; beat 24 (bar 7) is G4 on both.
    const at = (beat: number) =>
      melodyNotes(fake.nodes).find(
        (o) => Math.abs((o.startedAt as number) - beat * SPB) <= HUMANISE,
      )?.frequency.value;
    expect(at(16)).toBeCloseTo(698.4565, 3);
    expect(at(PASS + 16)).toBeCloseTo(1396.9129, 3);
    expect(at(PASS + 22)).toBeCloseTo(880, 3);
    expect(at(24)).toBeCloseTo(391.9954, 3);
    expect(at(PASS + 24)).toBeCloseTo(391.9954, 3);
  });

  it("keeps kicks on the grid after 3 passes (no drift from tick timing)", () => {
    const { fake, timer, seq } = setup();
    seq.start();
    run(fake, timer, 3 * PASS * SPB);
    startsOf(fake.nodes, "kick").forEach((t, n) => {
      expect(Math.abs(t - n * 2 * SPB)).toBeLessThan(1e-9);
    });
  });

  it.each([0.5, 5])("a tick %s s late plays no past note and keeps the phase", (late) => {
    const { fake, timer, seq } = setup();
    seq.start();
    run(fake, timer, 2);
    fake.advance(late);
    const before = fake.nodes.length;
    timer.fire();
    for (const s of sources(fake.nodes.slice(before))) {
      expect(s.startedAt as number).toBeGreaterThanOrEqual(fake.currentTime);
    }
    run(fake, timer, 4);
    const kicks = startsOf(fake.nodes, "kick");
    expect(new Set(kicks).size).toBe(kicks.length);
    for (const t of kicks) {
      const n = Math.round(t / (2 * SPB));
      expect(Math.abs(t - n * 2 * SPB)).toBeLessThan(1e-9);
    }
    // The kicks in the gap are skipped, not played late.
    expect(kicks.some((t) => t > 2 + AHEAD && t < 2 + late)).toBe(false);
  });

  it("does nothing new while the clock is stopped (suspended context)", () => {
    const { fake, timer, seq } = setup();
    seq.start();
    run(fake, timer, 1);
    fake.state = "suspended";
    const count = fake.nodes.length;
    for (let i = 0; i < 500; i++) timer.fire();
    expect(fake.nodes.length).toBe(count);
    fake.state = "running";
    run(fake, timer, 1);
    expect(fake.nodes.length).toBeGreaterThan(count);
  });

  it("start() twice does not double-schedule", () => {
    const once = setup(seededRandom(9));
    once.seq.start();
    run(once.fake, once.timer, 2);
    const twice = setup(seededRandom(9));
    twice.seq.start();
    twice.seq.start();
    run(twice.fake, twice.timer, 1);
    twice.seq.start();
    run(twice.fake, twice.timer, 1);
    expect(twice.fake.nodes.length).toBe(once.fake.nodes.length);
    expect(twice.timer.active).toEqual([25]);
    expect(twice.voices).toHaveLength(1);
  });
  it("start() on a suspended context starts, schedules the first window once and waits for the clock", () => {
    const { fake, bus, timer, seq } = setup();
    fake.state = "suspended";
    seq.start();
    expect(seq.isPlaying()).toBe(true);
    expect(timer.active).toEqual([25]);
    expect(startsOf(fake.nodes, "kick")).toEqual([0]);
    const count = fake.nodes.length;
    for (let i = 0; i < 100; i++) timer.fire();
    expect(fake.nodes.length).toBe(count);
    fake.state = "running";
    run(fake, timer, 1);
    expect(fake.nodes.length).toBeGreaterThan(count);
    expect(fadersOf(fake, bus)).toHaveLength(1);
  });
});

describe("tempo", () => {
  it("glides from 108 to 150 BPM over 2 s, then plays at 60/150 with shakers, four kicks a bar and a brighter pad", () => {
    const { fake, timer, seq } = setup();
    seq.start();
    run(fake, timer, 3);
    expect(seq.currentBpm()).toBe(108);
    seq.setTempo("final");
    const t0 = fake.currentTime;
    let top = 0;
    run(fake, timer, 1, () => (top = Math.max(top, seq.currentBpm())));
    expect(seq.currentBpm()).toBeGreaterThanOrEqual(128);
    expect(seq.currentBpm()).toBeLessThanOrEqual(130);
    run(fake, timer, 1, () => (top = Math.max(top, seq.currentBpm())));
    expect(seq.currentBpm()).toBeCloseTo(150, 6);
    run(fake, timer, 2 * PASS * SPB_FINAL, () => (top = Math.max(top, seq.currentBpm())));
    expect(top).toBeLessThanOrEqual(150 + 1e-9);

    const afterGlide = startsOf(fake.nodes, "kick").filter((t) => t > t0 + 2.1);
    for (let i = 1; i < afterGlide.length; i++) {
      expect((afterGlide[i] as number) - (afterGlide[i - 1] as number)).toBeCloseTo(SPB_FINAL, 9);
    }
    // One pass after the glide: 32 off-beat hats plus 96 shaker sixteenths.
    const from = afterGlide[0] as number;
    const pass = (part: Part) =>
      startsOf(fake.nodes, part).filter((t) => t >= from && t < from + PASS * SPB_FINAL - 1e-6);
    expect(pass("hat")).toHaveLength(128);
    expect(pass("kick")).toHaveLength(32);
    const padCutoffs = new Set(
      ofPart(fake.nodes, "pad")
        .filter((s) => (s.startedAt as number) > t0 + 0.2)
        .map((s) => firstFilter(s)?.frequency.value),
    );
    expect([...padCutoffs]).toEqual([2200]);
    expect(firstFilter(ofPart(fake.nodes, "pad")[0] as FakeSourceNode)?.frequency.value).toBe(1400);
  });

  it("never sounds a part twice at one instant through the glide and two passes at 150", () => {
    const { fake, timer, seq } = setup(() => 0.999999);
    seq.start();
    run(fake, timer, 3);
    seq.setTempo("final");
    run(fake, timer, 2 + 2 * PASS * SPB_FINAL);
    // Melody has partials and bass two layers per note: sources starting together are one note. Melody
    // starts are humanised by up to 8 ms each way. The pad crossfades its chords on purpose.
    for (const part of ["melody", "bass", "kick", "snare", "hat"] as const) {
      const spans = ofPart(fake.nodes, part)
        .map((s) => [s.startedAt as number, s.stoppedAt as number] as const)
        .sort((a, b) => a[0] - b[0]);
      let busyUntil = 0;
      let start = -1;
      for (const [from, to] of spans) {
        if (from - start > 1e-9) {
          expect(from, `${part} at ${from}`).toBeGreaterThanOrEqual(busyUntil - 1e-9);
          start = from;
        }
        // A source runs on for 15 ms after its envelope has reached the floor.
        busyUntil = Math.max(busyUntil, to - 0.015);
      }
      expect(spans.length).toBeGreaterThan(0);
    }
  });

  it("setTempo('normal') glides back to 108 and drops the shakers", () => {
    const { fake, timer, seq } = setup();
    seq.setTempo("final");
    seq.start();
    expect(seq.currentBpm()).toBe(150);
    run(fake, timer, 3);
    seq.setTempo("normal");
    const t0 = fake.currentTime;
    run(fake, timer, 2.05);
    expect(seq.currentBpm()).toBe(108);
    run(fake, timer, PASS * SPB);
    const kicks = startsOf(fake.nodes, "kick").filter((t) => t > t0 + 2.1);
    for (let i = 1; i < kicks.length; i++) {
      expect((kicks[i] as number) - (kicks[i - 1] as number)).toBeCloseTo(2 * SPB, 9);
    }
    const hats = startsOf(fake.nodes, "hat").filter((t) => t > t0 + 2.1);
    for (const t of hats) {
      const beat = (t - (kicks[0] as number)) / SPB;
      expect(Math.abs((((beat % 1) + 1) % 1) - 0.5)).toBeLessThan(1e-6);
    }
  });
});

describe("stop and clean-up", () => {
  it("stop(600) ramps the music to 0 over 0.6 s, schedules nothing more and releases everything", () => {
    const { fake, bus, timer, seq } = setup();
    seq.start();
    run(fake, timer, 2);
    const [fader] = fadersOf(fake, bus);
    const now = fake.currentTime;
    seq.stop(600);
    expect(seq.isPlaying()).toBe(false);
    expect(timer.active).toEqual([]);
    expect(fader?.gain.events.at(-1)).toEqual({
      type: "linearRampToValueAtTime",
      value: 0,
      time: now + 0.6,
    });
    const count = fake.nodes.length;
    timer.fire();
    fake.advance(1);
    timer.fire();
    expect(fake.nodes.length).toBe(count);
    for (const s of sources(fake.nodes)) {
      expect(s.ended).toBe(true);
      expect(s.stoppedAt as number).toBeLessThanOrEqual(now + 0.6 + 0.05);
    }
    expect(fake.nodes.filter((n) => n !== bus && !n.disconnected)).toEqual([]);
    seq.stop(600);
    expect(fake.nodes.length).toBe(count);
  });

  it("stop(NaN) fades over the shortest fade and never schedules at NaN", () => {
    const { fake, bus, timer, seq } = setup();
    seq.start();
    run(fake, timer, 1);
    const [fader] = fadersOf(fake, bus);
    const now = fake.currentTime;
    seq.stop(Number.NaN);
    expect(fader?.gain.events.at(-1)).toEqual({
      type: "linearRampToValueAtTime",
      value: 0,
      time: now + 0.015,
    });
    for (const n of fake.nodes) {
      for (const s of n instanceof FakeSourceNode ? [n] : []) {
        expect(Number.isNaN(s.stoppedAt)).toBe(false);
      }
    }
    for (const e of fader?.gain.events ?? []) expect(Number.isNaN(e.time)).toBe(false);
  });

  it("currentBpm after stop() keeps following the clock and the remembered tempo", () => {
    const { fake, timer, seq } = setup();
    seq.start();
    run(fake, timer, 1);
    expect(seq.currentBpm()).toBe(108);
    seq.setTempo("final");
    run(fake, timer, 0.5);
    seq.stop(100);
    const mid = seq.currentBpm();
    expect(mid).toBeGreaterThan(108);
    expect(mid).toBeLessThan(150);
    fake.advance(3);
    expect(seq.currentBpm()).toBe(150);
    seq.setTempo("normal");
    fake.advance(3);
    expect(seq.currentBpm()).toBe(108);
  });

  it("start() after stop() begins again at bar 1", () => {
    const { fake, timer, seq } = setup();
    seq.start();
    run(fake, timer, 5);
    seq.stop(100);
    fake.advance(0.3);
    const before = fake.nodes.length;
    seq.start();
    const restart = fake.currentTime;
    const made = fake.nodes.slice(before);
    expect(startsOf(made, "kick")).toEqual([restart]);
    expect(startsOf(made, "pad").filter((t) => t === restart)).toHaveLength(9);
    run(fake, timer, 1);
    const kicks = startsOf(fake.nodes.slice(before), "kick");
    expect(kicks).toHaveLength(2);
    expect(kicks[1]).toBeCloseTo(restart + 2 * SPB, 9);
  });

  it("holds the fader where the fade-in had got to when cancelAndHold is missing", () => {
    const { fake, bus, timer, seq } = setup(seededRandom(1), { cancelAndHold: false });
    seq.start();
    run(fake, timer, 0.2);
    const now = fake.currentTime;
    seq.stop(300);
    const [fader] = fadersOf(fake, bus);
    expect(fader?.gain.events.slice(-3)).toEqual([
      { type: "cancelScheduledValues", time: now },
      { type: "setValueAtTime", value: expect.closeTo(0.5, 9) as number, time: now },
      { type: "linearRampToValueAtTime", value: 0, time: now + 0.3 },
    ]);
    fake.advance(1);
    expect(fake.nodes.filter((n) => n !== bus && !n.disconnected)).toEqual([]);
  });

  it("starting and stopping 100 times leaves no node connected and no timer", () => {
    const { fake, bus, timer, seq } = setup();
    const before = connected(fake);
    for (let i = 0; i < 100; i++) {
      seq.start();
      run(fake, timer, 0.05 + (i % 5) * 0.1);
      seq.stop(i % 3 === 0 ? 0 : 200);
    }
    fake.advance(1);
    expect(connected(fake)).toBe(before);
    expect(fake.nodes.filter((n) => n !== bus && !n.disconnected)).toEqual([]);
    expect(sources(fake.nodes).every((s) => s.ended)).toBe(true);
    expect(timer.active).toEqual([]);
  });

  it("dispose() disconnects everything at once, clears the timer and ignores later calls", () => {
    const { fake, bus, timer, seq } = setup();
    seq.start();
    run(fake, timer, 1);
    seq.stop(500);
    seq.start();
    run(fake, timer, 0.2);
    seq.dispose();
    expect(timer.active).toEqual([]);
    expect(seq.isPlaying()).toBe(false);
    expect(fake.nodes.filter((n) => n !== bus && !n.disconnected)).toEqual([]);
    const count = fake.nodes.length;
    seq.start();
    seq.setTempo("final");
    seq.stop(100);
    seq.dispose();
    expect(fake.nodes.length).toBe(count);
    expect(timer.active).toEqual([]);
  });
});

describe("levels", () => {
  /** Everything of the first music voice, as a sound graph rooted at the voice's out. */
  function graphOf(fake: FakeAudioContext, voice: VoiceControl, bus: FakeNode) {
    const out = voice.voice.out as unknown as FakeGainNode;
    const first = fake.nodes.indexOf(out);
    const nodes = fake.nodes
      .slice(first)
      .filter((n) => n !== bus && !fadersOf(fake, bus).includes(n as FakeGainNode));
    // out and the gate are the voice's own; everything after is the instruments'.
    return { nodes, synthNodes: nodes.slice(2), out, outAssignmentsAtStart: 0, t0: voice.voice.t0 };
  }

  it.each([
    ["early and soft", () => 0],
    ["late and loud", () => 0.999999],
    ["seeded", seededRandom(5)],
  ])(
    "keeps the summed peak of the whole mix under 1 at every instant, both modes (%s)",
    (_, random) => {
      const { fake, bus, timer, seq, voices } = setup(random);
      seq.start();
      run(fake, timer, PASS * SPB + 0.5);
      seq.setTempo("final");
      run(fake, timer, 1.2 * PASS * SPB_FINAL + 2);
      checkGraphRules(graphOf(fake, voices[0] as VoiceControl, bus));
    },
  );

  it("keeps the summed peak under 1 on the lifted pass at 108 BPM too", () => {
    const { fake, bus, timer, seq, voices } = setup(seededRandom(7));
    seq.start();
    run(fake, timer, 2 * PASS * SPB + 0.5);
    // Pass 1 really is lifted: beat 16 is F6.
    expect(
      melodyNotes(fake.nodes).some((o) => Math.abs(o.frequency.value - 1396.9129) < 0.01),
    ).toBe(true);
    checkGraphRules(graphOf(fake, voices[0] as VoiceControl, bus));
  });

  it("pins VELOCITY_SPREAD at 0.1 and keeps every melody peak inside 0.9 to 1.1 of the base", () => {
    expect(VELOCITY_SPREAD).toBe(0.1);
    for (const random of [() => 0, () => 0.999999, seededRandom(11)]) {
      const { fake, timer, seq } = setup(random);
      seq.start();
      run(fake, timer, PASS * SPB);
      const peaks = melodyNotes(fake.nodes).map((o) => peakOf(layerOfSource(o) as FakeGainNode));
      expect(peaks.length).toBeGreaterThan(0);
      for (const p of peaks) {
        expect(p).toBeGreaterThanOrEqual(PEAKS.melody * (1 - VELOCITY_SPREAD) - 1e-9);
        expect(p).toBeLessThanOrEqual(PEAKS.melody * (1 + VELOCITY_SPREAD) + 1e-9);
      }
    }
    const lo = setup(() => 0);
    lo.seq.start();
    run(lo.fake, lo.timer, 2);
    const first = melodyNotes(lo.fake.nodes)[0] as FakeSourceNode;
    expect(peakOf(layerOfSource(first) as FakeGainNode)).toBeCloseTo(PEAKS.melody * 0.9, 9);
  });

  it("gives every part its table level times the mix factor", () => {
    const { fake, timer, seq } = setup(() => 0.5);
    seq.setTempo("final");
    seq.start();
    run(fake, timer, PASS * SPB_FINAL);
    const peaksOf = (part: Part) =>
      new Set(
        ofPart(fake.nodes, part).map((s) =>
          Number(peakOf(layerOfSource(s) as FakeGainNode).toFixed(9)),
        ),
      );
    expect([...peaksOf("kick")].sort()).toEqual(
      [PEAKS.kickExtra, PEAKS.kick].map((p) => Number(p.toFixed(9))).sort(),
    );
    expect([...peaksOf("snare")]).toEqual([Number(PEAKS.snare.toFixed(9))]);
    expect([...peaksOf("hat")].sort()).toEqual(
      [PEAKS.shaker, PEAKS.hatSoft, PEAKS.hatLoud].map((p) => Number(p.toFixed(9))).sort(),
    );
    expect([...peaksOf("bass")]).toEqual([Number(PEAKS.bassEnvelope.toFixed(9))]);
    expect([...peaksOf("pad")]).toEqual([Number(PEAKS.padEnvelope.toFixed(9))]);
    const shares = (part: Part) =>
      new Set(
        ofPart(fake.nodes, part).map((s) => {
          const share = s.connections[0];
          return share instanceof FakeGainNode ? Number(share.gain.value.toFixed(9)) : null;
        }),
      );
    expect([...shares("bass")].sort()).toEqual(
      PEAKS.bassShares.map((p) => Number(p.toFixed(9))).sort(),
    );
    expect([...shares("pad")]).toEqual([Number(PEAKS.padShare.toFixed(9))]);
    // random 0.5: velocity exactly 1.
    const melody = melodyNotes(fake.nodes).map((o) => peakOf(layerOfSource(o) as FakeGainNode));
    for (const p of melody) expect(p).toBeCloseTo(PEAKS.melody, 9);
  });
});

// ---------------------------------------------------------------- through the engine

describe("engine integration", () => {
  function engineSetup() {
    const harness = createFakeContext();
    const timer = manualTimer();
    const engine = createAudioEngine({
      createContext: harness.createContext,
      timer,
      random: seededRandom(2),
      volumes: { master: 1, music: 0.5, sfx: 1 },
    });
    /** The music bus: its gain starts at 0.5 squared. */
    const musicBus = () =>
      harness.fake.nodes.find(
        (n): n is FakeGainNode =>
          n instanceof FakeGainNode &&
          n.gain.events[0]?.type === "setValueAtTime" &&
          n.gain.events[0].value === 0.25,
      ) as FakeGainNode;
    const musicNodes = () => {
      const fader = fadersOf(harness.fake, musicBus());
      const first = Math.min(...fader.map((f) => harness.fake.nodes.indexOf(f)));
      return fader.length === 0 ? [] : harness.fake.nodes.slice(first);
    };
    return { harness, timer, engine, musicBus, musicNodes };
  }

  it("startMusic() before unlock creates nothing, then plays once unlock() completes", async () => {
    const { harness, timer, engine, musicNodes } = engineSetup();
    engine.startMusic();
    expect(harness.calls).toBe(0);
    expect(timer.active).toEqual([]);
    expect(engine.isMusicPlaying()).toBe(false);
    await engine.unlock();
    expect(engine.isMusicPlaying()).toBe(true);
    expect(timer.active).toEqual([25]);
    expect(startsOf(musicNodes(), "kick")).toEqual([0]);
  });

  it("stopMusic() before unlock cancels the pending start", async () => {
    const { timer, engine, musicNodes } = engineSetup();
    engine.startMusic();
    engine.stopMusic();
    await engine.unlock();
    expect(engine.isMusicPlaying()).toBe(false);
    expect(timer.active).toEqual([]);
    expect(musicNodes()).toEqual([]);
  });

  it("plays into the music bus, ignores a second startMusic() and fades out over 600 ms by default", async () => {
    const { harness, timer, engine, musicBus } = engineSetup();
    await engine.unlock();
    engine.startMusic();
    const count = harness.fake.nodes.length;
    engine.startMusic();
    expect(harness.fake.nodes.length).toBe(count);
    expect(timer.active).toEqual([25]);
    run(harness.fake, timer, 1);
    const [fader] = fadersOf(harness.fake, musicBus());
    const now = harness.fake.currentTime;
    engine.stopMusic();
    expect(engine.isMusicPlaying()).toBe(false);
    expect(fader?.gain.events.at(-1)).toEqual({
      type: "linearRampToValueAtTime",
      value: 0,
      time: now + 0.6,
    });
    engine.stopMusic();
    expect(timer.active).toEqual([]);
    harness.fake.advance(1);
    expect(fader?.disconnected).toBe(true);
  });

  it("startMusic() while suspended is playing, schedules nothing until resume, and stopMusic(NaN) uses the default fade", async () => {
    const { harness, timer, engine, musicBus } = engineSetup();
    await engine.unlock();
    await engine.suspend();
    engine.startMusic();
    expect(engine.isMusicPlaying()).toBe(true);
    const count = harness.fake.nodes.length;
    for (let i = 0; i < 50; i++) timer.fire();
    expect(harness.fake.nodes.length).toBe(count);
    await engine.resume();
    run(harness.fake, timer, 1);
    const [fader] = fadersOf(harness.fake, musicBus());
    const now = harness.fake.currentTime;
    engine.stopMusic({ fadeMs: Number.NaN });
    expect(fader?.gain.events.at(-1)).toEqual({
      type: "linearRampToValueAtTime",
      value: 0,
      time: now + 0.6,
    });
  });

  it("remembers the tempo set before the music starts", async () => {
    const { harness, timer, engine, musicNodes } = engineSetup();
    engine.setMusicTempo("final");
    engine.startMusic();
    await engine.unlock();
    run(harness.fake, timer, 1);
    const kicks = startsOf(musicNodes(), "kick");
    // Final mode has a kick on every beat: beats 0, 1 and 2 are inside the first second.
    expect(kicks).toHaveLength(3);
    expect(kicks[0]).toBe(0);
    expect(kicks[1]).toBeCloseTo(SPB_FINAL, 9);
  });

  it("dispose() stops the sequencer, clears its timer and makes the music calls no-ops", async () => {
    const { harness, timer, engine, musicNodes } = engineSetup();
    await engine.unlock();
    engine.startMusic();
    run(harness.fake, timer, 1);
    const nodes = musicNodes();
    await engine.dispose();
    expect(timer.active).toEqual([]);
    expect(engine.isMusicPlaying()).toBe(false);
    expect(nodes.every((n) => n.disconnected)).toBe(true);
    const count = harness.fake.nodes.length;
    engine.startMusic();
    engine.setMusicTempo("final");
    engine.stopMusic({ fadeMs: 100 });
    expect(harness.fake.nodes.length).toBe(count);
    expect(timer.active).toEqual([]);
  });
});
