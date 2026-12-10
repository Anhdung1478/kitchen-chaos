import { describe, expect, it } from "vitest";
import { createAudioEngine } from "../engine";
import {
  createFakeContext,
  FakeBiquadFilterNode,
  FakeBufferSourceNode,
  FakeGainNode,
  FakeNode,
  FakeOscillatorNode,
  FakeSourceNode,
  type FakeAudioContext,
} from "../testing/fake-audio-context";
import type { OneShotName, PlayOptions } from "../types";
import { jitter, midiToHz } from "./primitives";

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

interface Render {
  fake: FakeAudioContext;
  /** Nodes created by the last call only. */
  nodes: FakeNode[];
  t0: number;
}

/** Plays `name` `calls` times on a fresh engine (clock moves on between calls) and returns the last call's nodes. */
async function render(
  name: OneShotName,
  random: () => number,
  options: PlayOptions = {},
  calls = 1,
): Promise<Render> {
  const harness = createFakeContext();
  let clock = 0;
  const engine = createAudioEngine({
    createContext: harness.createContext,
    now: () => clock,
    random,
  });
  await engine.unlock();
  const fake = harness.fake;
  let before = 0;
  for (let i = 0; i < calls; i++) {
    clock += 1000;
    before = fake.nodes.length;
    expect(engine.play(name, options)).toBe(true);
  }
  return { fake, nodes: fake.nodes.slice(before), t0: fake.currentTime };
}

const sources = (r: Render) =>
  r.nodes.filter((n): n is FakeSourceNode => n instanceof FakeSourceNode);
const oscs = (r: Render) =>
  r.nodes.filter((n): n is FakeOscillatorNode => n instanceof FakeOscillatorNode);

/** The first gain node downstream of a source that has automation (its layer). */
function layerOf(source: FakeNode): FakeGainNode | undefined {
  const queue: FakeNode[] = [source];
  while (queue.length > 0) {
    const node = queue.shift() as FakeNode;
    if (node instanceof FakeGainNode && node.gain.events.length > 0) return node;
    for (const c of node.connections) if (c instanceof FakeNode) queue.push(c);
  }
  return undefined;
}

const SOUNDS: Array<[OneShotName, number, number]> = [
  // name, stated length (s), node bound
  ["footstep", 0.09, 14],
  ["dash", 0.34, 14],
  ["chop", 0.12, 20],
  ["pickup", 0.08, 14],
  ["place", 0.075, 14],
  ["throw", 0.14, 24],
  ["catch", 0.12, 28],
  ["trash", 0.21, 30],
];

describe("jitter and midiToHz", () => {
  it("maps the random range onto centre × (1 ± spread)", () => {
    expect(jitter(() => 0, 100, 0.1)).toBeCloseTo(90, 9);
    expect(jitter(() => 0.5, 100, 0.1)).toBe(100);
    expect(jitter(() => 0.999999, 100, 0.1)).toBeCloseTo(110, 3);
    expect(jitter(() => 0.999999, 100, 0.1)).toBeLessThan(110);
  });

  it("converts MIDI notes to Hz", () => {
    expect(midiToHz(69)).toBe(440);
    expect(midiToHz(81)).toBeCloseTo(880, 9);
    expect(midiToHz(60)).toBeCloseTo(261.6256, 3);
  });
});

describe.each(SOUNDS)("%s", (name, length, maxNodes) => {
  it("starts and stops every source within its stated length", async () => {
    const r = await render(name, seeded(3));
    const all = sources(r);
    expect(all.length).toBeGreaterThan(0);
    for (const s of all) {
      expect(s.started).toBe(true);
      expect(s.stoppedAt).not.toBeNull();
      expect(Number.isFinite(s.stoppedAt)).toBe(true);
      expect(s.startedAt as number).toBeGreaterThanOrEqual(r.t0);
    }
    const last = Math.max(...all.map((s) => s.stoppedAt as number));
    expect(last - r.t0).toBeLessThanOrEqual(length + 0.03);
    expect(r.nodes.length).toBeLessThanOrEqual(maxNodes);
  });

  it("stops each source after its envelope has reached the floor", async () => {
    const r = await render(name, seeded(3));
    for (const s of sources(r)) {
      const layer = layerOf(s);
      expect(layer).toBeDefined();
      const end = Math.max(...(layer as FakeGainNode).gain.events.map((e) => e.time));
      expect(s.stoppedAt as number).toBeGreaterThanOrEqual(end);
    }
  });

  it("anchors every ramp, never ramps to 0 and never exceeds peak 1", async () => {
    const r = await render(name, seeded(3));
    for (const node of r.nodes) {
      for (const param of node.params()) {
        const ev = param.events;
        ev.forEach((e, i) => {
          if (e.type === "exponentialRampToValueAtTime")
            expect(e.value).toBeGreaterThanOrEqual(0.0001);
          if (e.type === "linearRampToValueAtTime" || e.type === "exponentialRampToValueAtTime") {
            const prev = ev[i - 1];
            expect(prev?.type).toBeDefined();
            expect(prev?.time as number).toBeLessThanOrEqual(e.time);
            if (i === 1 || prev?.type === "setValueAtTime") {
              expect(ev[0]?.type).toBe("setValueAtTime");
            }
          }
          if ("value" in e && node instanceof FakeGainNode) expect(e.value).toBeLessThanOrEqual(1);
          if ("time" in e) expect(e.time).toBeGreaterThanOrEqual(r.t0);
        });
        if (ev.length > 0) expect(ev[0]?.type).toBe("setValueAtTime");
      }
    }
  });

  it("keeps every frequency within 20 Hz to 20 kHz, even at the pitch extremes and random extremes", async () => {
    for (const random of [() => 0, () => 0.999999]) {
      for (const pitch of [0.5, 2]) {
        const r = await render(name, random, { pitch });
        for (const n of r.nodes) {
          if (n instanceof FakeOscillatorNode || n instanceof FakeBiquadFilterNode) {
            const values = [
              n.frequency.value,
              ...n.frequency.events.map((e) => ("value" in e ? e.value : 0)),
            ];
            for (const f of values) {
              expect(f).toBeGreaterThanOrEqual(20);
              expect(f).toBeLessThanOrEqual(20000);
            }
          }
        }
      }
    }
  });

  it("is deterministic for a seed", async () => {
    const a = await render(name, seeded(11));
    const b = await render(name, seeded(11));
    const freqs = (r: Render) => oscs(r).map((o) => o.frequency.value);
    expect(freqs(a)).toEqual(freqs(b));
  });

  it("starts noise sources at a random offset in [0, 1.5]", async () => {
    const r = await render(name, seeded(5));
    for (const s of sources(r)) {
      if (s instanceof FakeBufferSourceNode) {
        expect(s.offset).toBeGreaterThanOrEqual(0);
        expect(s.offset).toBeLessThanOrEqual(1.5);
      }
    }
  });
});

describe("variation and options", () => {
  it("footstep differs between seeds and repeats for the same seed", async () => {
    const f = async (seed: number) =>
      oscs(await render("footstep", seeded(seed)))[0]?.frequency.value;
    expect(await f(1)).not.toBe(await f(2));
    expect(await f(1)).toBe(await f(1));
  });

  it("footstep alternates the foot: odd calls are about 7% lower", async () => {
    const f = async (calls: number) =>
      oscs(await render("footstep", () => 0.5, {}, calls))[0]?.frequency.value as number;
    expect((await f(2)) / (await f(1))).toBeCloseTo(0.93, 6);
    expect((await f(3)) / (await f(1))).toBeCloseTo(1, 6);
  });

  it("chop raises pitch by 1.12 on every 3rd call", async () => {
    const f = async (calls: number) =>
      oscs(await render("chop", () => 0.5, {}, calls))[0]?.frequency.value as number;
    expect((await f(3)) / (await f(1))).toBeCloseTo(1.12, 6);
    expect((await f(2)) / (await f(1))).toBeCloseTo(1, 6);
    expect((await f(6)) / (await f(1))).toBeCloseTo(1.12, 6);
  });

  it("pitch 2 doubles the first oscillator of pickup", async () => {
    const f = async (pitch: number) =>
      oscs(await render("pickup", () => 0.5, { pitch }))[0]?.frequency.value as number;
    expect((await f(2)) / (await f(1))).toBeCloseTo(2, 6);
  });

  it("scales peaks by the gain option", async () => {
    const peak = async (gain: number) => {
      const r = await render("place", () => 0.5, { gain });
      const layer = layerOf(sources(r)[0] as FakeSourceNode) as FakeGainNode;
      return Math.max(...layer.gain.events.map((e) => ("value" in e ? e.value : 0)));
    };
    expect((await peak(0.5)) / (await peak(1))).toBeCloseTo(0.5, 6);
  });
});
