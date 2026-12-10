import { describe, expect, it } from "vitest";
import { createNoiseBuffers } from "./noise";
import {
  FakeAudioContext,
  FakeBufferSourceNode,
  type FakeNode,
  FakeOscillatorNode,
} from "./testing/fake-audio-context";
import { createVoice, type Voice } from "./voice";

/** A running fake context and a loop-like voice on it (60 ms fade-in from the floor). */
async function voiceOnFake(random: () => number = () => 0.5) {
  const fake = new FakeAudioContext();
  await fake.resume();
  const ctx = fake as unknown as AudioContext;
  let cleanups = 0;
  const control = createVoice({
    ctx,
    destination: ctx.destination,
    pan: 0,
    noise: createNoiseBuffers(ctx, random),
    random,
    fadeIn: { floor: 0.0001, seconds: 0.06 },
    onCleanup: () => cleanups++,
  });
  return { fake, control, v: control.voice, cleanupCount: () => cleanups };
}

/** A 30 ms blip on `e` (oscillator and layer gain), stopped by its own build. */
function blip(e: Voice): void {
  const osc = e.osc("sine", 440);
  const layer = e.gain(0);
  osc.connect(layer);
  layer.connect(e.out);
  e.env(layer.gain, [
    ["set", 0, e.t0],
    ["lin", 0.5, e.t0 + 0.005],
    ["exp", 0.0001, e.t0 + 0.03],
  ]);
  e.start(osc, e.t0);
  e.stop(osc, e.t0 + 0.03);
}

/** A permanent looping noise bed on the voice. */
function bed(v: Voice): FakeBufferSourceNode {
  const src = v.noise("brown", true);
  src.connect(v.out);
  v.start(src, v.t0);
  return src as unknown as FakeBufferSourceNode;
}

const live = (fake: FakeAudioContext) => fake.nodes.filter((n) => !n.disconnected).length;
const created = (fake: FakeAudioContext, from: number): FakeNode[] => fake.nodes.slice(from);

describe("Voice.child", () => {
  it("builds on the parent's out with t0 = when, and releases its nodes when its sources end", async () => {
    const { fake, control, v } = await voiceOnFake();
    bed(v);
    const permanent = control.trackedNodes;
    const before = fake.nodes.length;
    let seen: Voice | undefined;
    v.child(0.05, (e) => {
      seen = e;
      blip(e);
    });
    expect(seen?.t0).toBe(0.05);
    expect(seen?.out).toBe(v.out);
    const childNodes = created(fake, before);
    expect(childNodes).toHaveLength(2);
    expect(control.trackedNodes).toBe(permanent + 2);

    fake.advance(0.1);
    expect(childNodes.every((n) => n.disconnected)).toBe(true);
    expect(control.trackedNodes).toBe(permanent);
    expect(seen?.ended).toBe(true);
    expect(() => seen?.osc("sine", 220)).toThrow("the voice has ended");
    // The parent is untouched and keeps building.
    expect(control.cleanedUp).toBe(false);
    expect(v.ended).toBe(false);
    expect((v.out as unknown as FakeNode).connections).not.toHaveLength(0);
    expect((v.out as unknown as FakeNode).disconnected).toBe(false);
  });

  it("is released by its sources' ended signal: one child, two sources, released after the last", async () => {
    const { fake, control, v } = await voiceOnFake();
    bed(v);
    const permanent = control.trackedNodes;
    v.child(0, (e) => {
      const a = e.osc("sine", 300);
      const b = e.osc("sine", 600);
      a.connect(e.out);
      b.connect(e.out);
      e.start(a, 0);
      e.start(b, 0);
      e.stop(a, 0.02);
      e.stop(b, 0.08);
    });
    fake.advance(0.05);
    expect(control.trackedNodes).toBe(permanent + 2);
    fake.advance(0.05);
    expect(control.trackedNodes).toBe(permanent);
  });

  it("counts its sources as the parent's: a sealed parent waits for a child", async () => {
    const { fake, control, v, cleanupCount } = await voiceOnFake();
    v.child(0.01, blip);
    control.seal();
    expect(control.cleanedUp).toBe(false);
    fake.advance(0.02);
    expect(control.cleanedUp).toBe(false);
    fake.advance(0.05);
    expect(control.cleanedUp).toBe(true);
    expect(cleanupCount()).toBe(1);
    expect(fake.nodes.every((n) => n.disconnected)).toBe(true);
  });

  it("a child that starts no source is released as soon as its build returns", async () => {
    const { fake, control, v } = await voiceOnFake();
    bed(v);
    const permanent = control.trackedNodes;
    const before = fake.nodes.length;
    let seen: Voice | undefined;
    v.child(0.1, (e) => {
      seen = e;
      e.osc("sine", 440).connect(e.out);
      e.gain(0.5);
    });
    expect(created(fake, before)).toHaveLength(2);
    expect(created(fake, before).every((n) => n.disconnected)).toBe(true);
    expect(control.trackedNodes).toBe(permanent);
    expect(seen?.ended).toBe(true);
    expect(() => seen?.gain()).toThrow("the voice has ended");
  });

  it("a build that throws stops what it started, releases its nodes and rethrows", async () => {
    const { fake, control, v } = await voiceOnFake();
    bed(v);
    const permanent = control.trackedNodes;
    const before = fake.nodes.length;
    expect(() =>
      v.child(0.1, (e) => {
        const osc = e.osc("sine", 440);
        osc.connect(e.out);
        e.start(osc, 0.1);
        throw new Error("bad event");
      }),
    ).toThrow("bad event");
    const [osc] = created(fake, before) as FakeOscillatorNode[];
    expect(osc?.stoppedAt).toBe(0.1); // stopped at once, but never before its own start
    expect(osc?.disconnected).toBe(true);
    expect(control.trackedNodes).toBe(permanent);
    fake.advance(0.2);
    expect(control.cleanedUp).toBe(false);
  });

  it("fadeOut ends every live child at once: stopped by the parent's stop time, no new child", async () => {
    const { fake, control, v } = await voiceOnFake();
    bed(v);
    const before = fake.nodes.length;
    let seen: Voice | undefined;
    v.child(0.15, (e) => {
      seen = e;
      const osc = e.osc("sine", 440);
      osc.connect(e.out);
      e.start(osc, 0.15);
      e.stop(osc, 5);
    });
    fake.advance(0.1);
    control.fadeOut(0.08, 0.2);
    expect(seen?.ended).toBe(true);
    expect(v.ended).toBe(true);
    expect(() => v.child(0.2, blip)).toThrow("Voice.child(): the voice has ended");
    const [osc] = created(fake, before) as FakeOscillatorNode[];
    expect(osc?.stoppedAt).toBeCloseTo(0.3, 9);
    fake.advance(0.3);
    expect(control.cleanedUp).toBe(true);
    expect(fake.nodes.every((n) => n.disconnected)).toBe(true);
  });

  it("kill disconnects the children with everything else at once", async () => {
    const { fake, control, v } = await voiceOnFake();
    bed(v);
    v.child(0.05, blip);
    v.child(0.1, blip);
    control.kill();
    expect(control.cleanedUp).toBe(true);
    expect(fake.nodes.every((n) => n.disconnected)).toBe(true);
    // Stopped now, or at their own start if that is later: never a stop before a start.
    for (const n of fake.nodes) {
      if (n instanceof FakeOscillatorNode) expect(n.stoppedAt).toBe(n.startedAt);
    }
    expect(() => v.child(0.2, blip)).toThrow("the voice has ended");
    expect(() => fake.advance(1)).not.toThrow();
  });

  it("starts the child's noise at an offset from the random it is given", async () => {
    const { fake, v } = await voiceOnFake(() => 0.5);
    const before = fake.nodes.length;
    const burst = (e: Voice) => {
      const src = e.noise("white");
      src.connect(e.out);
      e.start(src, e.t0);
      e.stop(src, e.t0 + 0.01);
    };
    v.child(0, burst, () => 0.2);
    v.child(0, burst);
    const [own, inherited] = created(fake, before) as FakeBufferSourceNode[];
    expect(own?.offset).toBeCloseTo(0.3, 9);
    expect(inherited?.offset).toBeCloseTo(0.75, 9);
  });

  it("over 2 simulated minutes of micro-events, live and tracked nodes stay bounded at every step", async () => {
    const { fake, control, v } = await voiceOnFake();
    bed(v);
    const permanent = control.trackedNodes;
    // A loop-like ticker: every 100 ms, schedule the events of the next 200 ms, one every 50 ms.
    // At most 5 events (2 nodes each) are scheduled or sounding at once.
    let next = 0;
    let events = 0;
    for (let step = 0; step < 1200; step++) {
      const now = fake.currentTime;
      while (next < now + 0.2) {
        v.child(Math.max(next, now), blip);
        next += 0.05;
        events++;
      }
      fake.advance(0.1);
      expect(live(fake)).toBeLessThan(60);
      expect(control.trackedNodes).toBeLessThanOrEqual(permanent + 5 * 2);
    }
    expect(events).toBeGreaterThan(2_000);
    control.fadeOut(0.08, 0.2);
    fake.advance(0.5);
    expect(control.cleanedUp).toBe(true);
    expect(live(fake)).toBe(0);
  });
});
