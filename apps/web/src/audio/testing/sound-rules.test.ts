import { afterEach, describe, expect, it } from "vitest";
import { oneShotRegistry } from "../engine";
import type { OneShotName, OneShotSynth, SynthParams } from "../types";
import type { Voice } from "../voice";
import { checkGraphRules, checkSummedPeak, expectSoundRules, playSound } from "./sound-rules";

const saved = { ...oneShotRegistry };
afterEach(() => {
  for (const key of Object.keys(oneShotRegistry)) delete oneShotRegistry[key as OneShotName];
  Object.assign(oneShotRegistry, saved);
});

const LIMITS = { maxNodes: 20, maxSeconds: 0.3 };

interface BlipOptions {
  freq?: number;
  freqTo?: number;
  peak?: number;
  stop?: number;
  start?: number;
  skipStart?: boolean;
  skipStop?: boolean;
  exp?: number;
  anchor?: boolean;
  /** Route the layer to out through a filter or a half-gain node instead of directly. */
  route?: "filter" | "half";
}

/** A correct 100 ms blip; the broken synths below change one thing each. */
function blip(v: Voice, p: SynthParams, o: BlipOptions = {}): void {
  const t = v.t0 + (o.start ?? 0);
  const osc = v.osc("sine", o.freq ?? 440);
  const layer = v.gain(0);
  osc.connect(layer);
  if (o.route === "filter") {
    const f = v.filter("lowpass", 2000);
    layer.connect(f);
    f.connect(v.out);
  } else if (o.route === "half") {
    const h = v.gain(0.5);
    layer.connect(h);
    h.connect(v.out);
  } else {
    layer.connect(v.out);
  }
  if (o.freqTo !== undefined) {
    osc.frequency.setValueAtTime(o.freq ?? 440, t);
    osc.frequency.exponentialRampToValueAtTime(o.freqTo, t + 0.1);
  }
  if (o.anchor === false) {
    layer.gain.linearRampToValueAtTime(o.peak ?? p.gain, t + 0.005);
    layer.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  } else {
    layer.gain.setValueAtTime(0, t);
    layer.gain.linearRampToValueAtTime(o.peak ?? p.gain, t + 0.005);
    layer.gain.exponentialRampToValueAtTime(o.exp ?? 0.0001, t + 0.1);
  }
  if (o.skipStart) return;
  v.start(osc, t);
  if (!o.skipStop) v.stop(osc, o.stop ?? t + 0.115);
}

const good: OneShotSynth = (v, p) => blip(v, p);

async function broken(synth: OneShotSynth, rule: string, limits = LIMITS): Promise<void> {
  oneShotRegistry.footstep = synth;
  await expect(expectSoundRules("footstep", limits)).rejects.toThrow(`"${rule}"`);
}

describe("expectSoundRules", () => {
  it("passes a correct sound", async () => {
    oneShotRegistry.footstep = good;
    await expectSoundRules("footstep", LIMITS);
  });

  it("fails an unanchored ramp", () =>
    broken((v, p) => blip(v, p, { anchor: false }), "anchored ramps"));
  it("fails an exponential ramp below the floor", () =>
    broken((v, p) => blip(v, p, { exp: 0.00001 }), "positive exponential endpoints"));
  it("fails a source that is never stopped", () =>
    broken((v, p) => blip(v, p, { skipStop: true }), "sources stopped"));
  it("fails a source stopped before its envelope ends", () =>
    broken(
      (v, p) => blip(v, p, { stop: v.t0 + 0.05 }),
      "sources stopped after the envelope floor",
    ));
  it("fails a frequency out of range", () =>
    broken((v, p) => blip(v, p, { freq: 25000 }), "frequency range"));
  it("fails something scheduled in the past", () =>
    broken((v, p) => blip(v, p, { start: -0.01 }), "nothing in the past"));
  it("fails a node count that is not exact", () => {
    oneShotRegistry.footstep = good;
    return expect(expectSoundRules("footstep", { maxSeconds: 0.3, nodes: 99 })).rejects.toThrow(
      '"node count"',
    );
  });
  it("passes the exact node count", async () => {
    oneShotRegistry.footstep = good;
    await expectSoundRules("footstep", { maxSeconds: 0.3, nodes: 4 });
  });
  it("fails too many nodes", () => {
    oneShotRegistry.footstep = good;
    return expect(expectSoundRules("footstep", { ...LIMITS, maxNodes: 3 })).rejects.toThrow(
      '"node count"',
    );
  });
  it("fails a sound that runs too long", () => {
    oneShotRegistry.footstep = good;
    return expect(expectSoundRules("footstep", { ...LIMITS, maxSeconds: 0.05 })).rejects.toThrow(
      '"length"',
    );
  });
  it("fails automation of out.gain", () =>
    broken((v, p) => {
      v.out.gain.setValueAtTime(0.5, v.t0);
      blip(v, p);
    }, "out untouched"));
  it("fails layers summing above 1 at out", () =>
    broken((v) => {
      blip(v, { gain: 1 } as SynthParams, { peak: 0.7 });
      blip(v, { gain: 1 } as SynthParams, { peak: 0.7 });
    }, "summed peak"));
  it("fails layers that reach out through a filter and sum above 1", () =>
    broken((v, p) => {
      blip(v, p, { peak: p.gain * 2.7, route: "filter" });
      blip(v, p, { peak: p.gain * 2.7, route: "filter" });
    }, "summed peak"));
  it("multiplies gains in series along a path (passes when the product is within 1)", async () => {
    oneShotRegistry.footstep = (v, p) => {
      blip(v, p, { peak: p.gain * 2.7, route: "half" });
      blip(v, p, { peak: p.gain * 2.7, route: "half" });
    };
    await expectSoundRules("footstep", LIMITS);
  });
  it("fails an exponential ramp that starts below the floor", () =>
    broken((v, p) => {
      const osc = v.osc("sine", 440);
      const layer = v.gain(0);
      osc.connect(layer);
      layer.connect(v.out);
      layer.gain.setValueAtTime(0, v.t0);
      layer.gain.exponentialRampToValueAtTime(p.gain, v.t0 + 0.1);
      v.start(osc, v.t0);
      v.stop(osc, v.t0 + 0.12);
    }, "positive exponential endpoints"));
  it("fails a frequency ramp that ends out of range", () =>
    broken((v, p) => blip(v, p, { freqTo: 30000 }), "frequency range"));
  it("fails a source that is created and never started", () =>
    broken((v, p) => blip(v, p, { skipStart: true }), "sources started"));
  it("fails a direct out.gain.value assignment", () =>
    broken((v, p) => {
      v.out.gain.value = 0.5;
      blip(v, p);
    }, "out untouched"));
  it("fails a node that never reaches out", () =>
    broken((v, p) => {
      v.filter("lowpass", 1000);
      blip(v, p);
    }, "everything reaches out"));
  it("fails a synth that ignores params.gain", () =>
    broken((v) => blip(v, { gain: 1 } as SynthParams, { peak: 0.4 }), "gain scaling"));
});

/**
 * A full-level note for "serve" (level 1, so p.gain is the level at out): attack 5 ms, back to the floor
 * 0.1 s after `start` (or never, with `hold`), stopped 0.115 s after `start`.
 */
function note(v: Voice, p: SynthParams, start: number, hold = false): void {
  const t = v.t0 + start;
  const osc = v.osc("sine", 440);
  const layer = v.gain(0);
  osc.connect(layer);
  layer.connect(v.out);
  layer.gain.setValueAtTime(0, t);
  layer.gain.linearRampToValueAtTime(p.gain, t + 0.005);
  if (!hold) layer.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  v.start(osc, t);
  v.stop(osc, t + 0.115);
}

describe("summed peak is time-aware", () => {
  const limits = { maxNodes: 20, maxSeconds: 0.3 };

  it("passes two sequential full-level notes", async () => {
    oneShotRegistry.serve = (v, p) => {
      note(v, p, 0);
      note(v, p, 0.1);
    };
    await expectSoundRules("serve", limits);
  });

  it("fails the same two notes overlapping by 1 ms", async () => {
    oneShotRegistry.serve = (v, p) => {
      note(v, p, 0);
      note(v, p, 0.099);
    };
    await expect(expectSoundRules("serve", limits)).rejects.toThrow('"summed peak"');
  });

  it("counts a layer whose envelope never returns to the floor as active until its source stops", async () => {
    oneShotRegistry.serve = (v, p) => {
      note(v, p, 0, true);
      note(v, p, 0.11);
    };
    await expect(expectSoundRules("serve", limits)).rejects.toThrow('"summed peak"');
    oneShotRegistry.serve = (v, p) => {
      note(v, p, 0);
      note(v, p, 0.11);
    };
    await expectSoundRules("serve", limits);
  });

  it("counts a gain's plain value, held from the start until its first automation event", async () => {
    // A note at 0.9 at once, and a layer whose plain value is 0.5 until its envelope begins at 0.2 s.
    oneShotRegistry.serve = (v, p) => {
      note(v, { ...p, gain: p.gain * 0.9 }, 0);
      const osc = v.osc("sine", 660);
      const layer = v.gain(p.gain * 0.5);
      osc.connect(layer);
      layer.connect(v.out);
      const t = v.t0 + 0.2;
      layer.gain.setValueAtTime(0, t);
      layer.gain.linearRampToValueAtTime(p.gain * 0.05, t + 0.005);
      layer.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      v.start(osc, v.t0);
      v.stop(osc, t + 0.065);
    };
    const s = await playSound("serve");
    expect(() => checkSummedPeak(s)).toThrow('"summed peak"');
  });

  it("stays as strict as before for layers that overlap (three at once at 0.4)", async () => {
    oneShotRegistry.serve = (v, p) => {
      for (let i = 0; i < 3; i++) note(v, { ...p, gain: p.gain * 0.4 }, 0.02 * i);
    };
    await expect(expectSoundRules("serve", limits)).rejects.toThrow('"summed peak"');
  });
});

describe("graph rules with an LFO on a param", () => {
  /** A held layer at `level` with a 0.3 Hz LFO of `depth` on its gain; the LFO's target is `target`. */
  function lfoSound(level: number, depth: number, target: "layer" | "orphan"): OneShotSynth {
    return (v, p) => {
      const osc = v.osc("sine", 440);
      const layer = v.gain(p.gain * level);
      osc.connect(layer);
      layer.connect(v.out);
      const lfo = v.osc("sine", 0.3);
      const scale = v.gain(p.gain * depth);
      lfo.connect(scale);
      scale.connect(target === "layer" ? layer.gain : v.filter("lowpass", 1000).frequency);
      for (const src of [osc, lfo]) {
        v.start(src, v.t0);
        v.stop(src, v.t0 + 1);
      }
    };
  }

  it("treats an LFO feeding a param of a node that reaches out as reaching out, below 20 Hz", async () => {
    oneShotRegistry.serve = lfoSound(0.6, 0.3, "layer");
    checkGraphRules(await playSound("serve"));
  });

  it("fails an LFO whose param belongs to a node that never reaches out", async () => {
    oneShotRegistry.serve = lfoSound(0.6, 0.3, "orphan");
    const s = await playSound("serve");
    expect(() => checkGraphRules(s)).toThrow('"everything reaches out"');
  });

  it("adds the modulation depth to the layer's level in the summed peak", async () => {
    oneShotRegistry.serve = lfoSound(0.8, 0.3, "layer");
    const s = await playSound("serve");
    expect(() => checkGraphRules(s)).toThrow('"summed peak"');
  });

  it("still fails a sub-audio oscillator that is heard directly", async () => {
    oneShotRegistry.serve = (v, p) => {
      const osc = v.osc("sine", 5);
      const layer = v.gain(p.gain * 0.5);
      osc.connect(layer);
      layer.connect(v.out);
      v.start(osc, v.t0);
      v.stop(osc, v.t0 + 0.1);
    };
    const s = await playSound("serve");
    expect(() => checkGraphRules(s)).toThrow('"frequency range"');
  });
});
