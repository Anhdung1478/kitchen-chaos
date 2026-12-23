import type { LoopName, LoopSynth, OneShotName, OneShotSynth } from "../types";
import { EXP_FLOOR } from "../voice";
import { bed, chain, lfo, loopRandom } from "./loops";
import { BRIGHT_LOWPASS_HZ, clampHz, jitter, noiseBurst, STOP_TAIL_S, tone } from "./primitives";

/** When each creak of a turning plank starts, in seconds: the wood sticks and slips, ever slower. */
const CREAK_PULSES_S = [0, 0.09, 0.17, 0.26, 0.36, 0.47, 0.58];
/** The last pulse's envelope reaches the floor here, before the quarter turn (0.8 s) ends. */
const CREAK_END_S = 0.65;

/** A wooden creak: a rising sawtooth through a narrow band, in short pulses, over a low groan. */
const plankCreak: OneShotSynth = (v, p) => {
  const hz = jitter(p.random, 95, 0.1) * p.pitch;
  const osc = v.osc("sawtooth", clampHz(hz));
  const wood = v.filter("bandpass", clampHz(jitter(p.random, 850, 0.15) * p.pitch), 4);
  const layer = v.gain(0);
  osc.connect(wood);
  wood.connect(layer);
  layer.connect(v.out);
  v.env(osc.frequency, [
    ["set", clampHz(hz), v.t0],
    ["exp", clampHz((hz * 135) / 95), v.t0 + CREAK_END_S],
  ]);
  v.env(
    layer.gain,
    CREAK_PULSES_S.flatMap((at) => [
      ["set", 0, v.t0 + at] as const,
      ["lin", p.gain, v.t0 + at + 0.012] as const,
      ["exp", EXP_FLOOR, v.t0 + at + 0.07] as const,
    ]),
  );
  v.start(osc, v.t0);
  v.stop(osc, v.t0 + CREAK_END_S + STOP_TAIL_S);
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: 450 * p.pitch }],
    attackMs: 100,
    decayMs: 550,
    peak: p.gain * 0.5,
  });
};

/** "Clunk": the plank settles against the other basket. */
const plankLock: OneShotSynth = (v, p) => {
  tone(v, {
    type: "sine",
    from: jitter(p.random, 170, 0.06) * p.pitch,
    to: 90 * p.pitch,
    sweepMs: 80,
    decayMs: 110,
    peak: p.gain,
  });
  tone(v, {
    type: "triangle",
    from: 330 * p.pitch,
    decayMs: 50,
    peak: p.gain * 0.5,
    lowpass: BRIGHT_LOWPASS_HZ,
  });
  noiseBurst(v, {
    kind: "white",
    filter: [{ type: "lowpass", from: 2200 * p.pitch }],
    decayMs: 25,
    peak: p.gain * 0.35,
  });
};

/** Open air: a band of pink noise that wanders in pitch and strength, over a low brown body. */
const wind: LoopSynth = (v, p) => {
  const random = loopRandom(p);
  const mix = v.gain(p.gain);
  mix.connect(v.out);
  const air = chain(v, bed(v, "pink"), [["bandpass", 500, 0.7]], 0.7, mix);
  chain(v, bed(v, "brown"), [["lowpass", 350]], 0.3, mix);
  lfo(v, random, 0.13, 220, (air.filters[0] as BiquadFilterNode).frequency);
  lfo(v, random, 0.21, p.gain * 0.3, mix.gain);
  return {};
};

/** The one-shots of the Sky Balloons (chapter 5). */
export const skySynths = {
  plankCreak,
  plankLock,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;

/** The loop of the Sky Balloons. */
export const skyLoops = {
  wind,
} satisfies Partial<Record<LoopName, LoopSynth>>;
