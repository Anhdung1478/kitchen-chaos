import { afterEach, describe, expect, it } from "vitest";
import { oneShotRegistry } from "../engine";
import type { OneShotName, OneShotSynth, SynthParams } from "../types";
import type { Voice } from "../voice";
import { expectSoundRules } from "./sound-rules";

const saved = { ...oneShotRegistry };
afterEach(() => {
  for (const key of Object.keys(oneShotRegistry)) delete oneShotRegistry[key as OneShotName];
  Object.assign(oneShotRegistry, saved);
});

const LIMITS = { maxNodes: 20, maxSeconds: 0.3 };

/** A correct 100 ms blip; the broken synths below change one thing each. */
function blip(
  v: Voice,
  p: SynthParams,
  o: {
    freq?: number;
    peak?: number;
    stop?: number;
    start?: number;
    skipStop?: boolean;
    exp?: number;
    anchor?: boolean;
  } = {},
): void {
  const t = v.t0 + (o.start ?? 0);
  const osc = v.osc("sine", o.freq ?? 440);
  const layer = v.gain(0);
  osc.connect(layer);
  layer.connect(v.out);
  if (o.anchor === false) {
    layer.gain.linearRampToValueAtTime(o.peak ?? p.gain, t + 0.005);
    layer.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  } else {
    layer.gain.setValueAtTime(0, t);
    layer.gain.linearRampToValueAtTime(o.peak ?? p.gain, t + 0.005);
    layer.gain.exponentialRampToValueAtTime(o.exp ?? 0.0001, t + 0.1);
  }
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
  it("fails a synth that ignores params.gain", () =>
    broken((v) => blip(v, { gain: 1 } as SynthParams, { peak: 0.4 }), "gain scaling"));
});
