/**
 * The music's instruments. Each builds one note on a child voice of the music voice (so its nodes are
 * released when it ends) from `tone`, `noiseBurst` and voice layer gains, and never touches `out.gain`.
 *
 * No note of a part outlasts its written length: every note ends (its envelope at the floor) a few ms
 * before the next note of the same part may start, so a part never sounds twice at one instant. The pad
 * is the one exception on purpose: its 350 ms release crossfades into the next chord, and the mix below
 * counts both chords.
 */
import { BRIGHT_LOWPASS_HZ, midiToHz, noiseBurst, STOP_TAIL_S, tone } from "../synth/primitives";
import { EXP_FLOOR, type Voice } from "../voice";
import type { PartKind } from "./song";

/**
 * The whole music mix is scaled by this, so that the summed peak of everything sounding at the busiest
 * instant stays under 1 before the music bus (whose gain, the user's music volume squared, does the rest:
 * the music is not scaled by a volume here). The busiest instant is a bar line in final mode, with the
 * melody at the top of its velocity range:
 *   melody 0.20 x 1.1 (velocity +10%)          = 0.22
 *   pad: two chords crossfading, 2 x 3 x 0.05   = 0.30
 *   bass                                        = 0.28
 *   kick                                        = 0.30
 *   shaker on the downbeat                      = 0.045
 *   total 1.145; x 0.8 = 0.92 (normal mode, no shaker: 1.10 x 0.8 = 0.88).
 * On beats 2 and 4 of final mode the snare (0.07) sounds with the softer extra kick (0.2): together less
 * than the downbeat's kick. A beat is at least 400 ms and a kick is over in 157 ms, so the off-beat hat
 * (0.05) starts after it has ended (a half beat is at least 200 ms) and adds nothing to it. 0.8 leaves
 * 8% of headroom for the humanised timing.
 */
export const MUSIC_MIX = 0.8;

/** Peak gain of each part before the mix factor (the plan's "Instruments" table). */
const PEAK = {
  melody: 0.2,
  /** Per chord note (three per chord). */
  padNote: 0.05,
  bass: 0.28,
  kick: 0.3,
  /** The final-mode kick on beats 2 and 4, softer than the one on 1 and 3. */
  kickExtra: 0.2,
  snare: 0.07,
  /** The off-beat hat alternates loud and soft by beat. */
  hat: 0.05,
  hatSoft: 0.03,
  /** The final-mode sixteenths. */
  shaker: 0.045,
} as const;

/** Melody notes start up to this much early or late (random), for a human feel. */
export const HUMANISE_S = 0.008;
/** Melody velocity (peak) varies by this fraction either way. */
export const VELOCITY_SPREAD = 0.1;
/** Silence left at the end of each note before the next note of its part. */
const NOTE_GAP_S = 0.005;

/** One note, as the sequencer hands it over. */
export interface PartNote {
  kind: PartKind;
  /** The MIDI note played (after the pass's octave lift); unused for drums. */
  midi: number;
  /** Beat within the loop: the hat's accent and the kick's strength depend on it. */
  beat: number;
  /** Seconds from the note's start to the end of its written length. */
  duration: number;
  /** Final mode: the pad's low-pass opens. */
  final: boolean;
  /** Peak multiplier (melody: 0.9 to 1.1; others 1). */
  velocity: number;
}

// ------------------------------------------------------------------ melody ("marimba-pluck")

/** [frequency multiple, wave, peak relative to the fundamental, decay relative to the fundamental's]. */
const MELODY_PARTIALS = [
  [1, "sine", 1, 1],
  [2, "triangle", 0.25, 1],
  [4, "sine", 0.08, 0.5],
] as const;
/** The partials' peaks add up to this, so the note's summed peak is its part peak. */
const MELODY_SUM = 1.33;
const MELODY_ATTACK_MS = 4;
const MELODY_LOWPASS_HZ = 4500;
const MELODY_MAX_DECAY_S = 0.42;
/** Notes at or above F5 ring 10% longer. */
const MELODY_LONG_FROM = 77;

function melody(v: Voice, n: PartNote): void {
  const peak = (PEAK.melody * MUSIC_MIX * n.velocity) / MELODY_SUM;
  const ring = Math.min(n.duration, MELODY_MAX_DECAY_S) * (n.midi >= MELODY_LONG_FROM ? 1.1 : 1);
  // The note must end before the next one starts, even if humanising moves both towards each other.
  const room = n.duration - 2 * HUMANISE_S - NOTE_GAP_S - MELODY_ATTACK_MS / 1000 - STOP_TAIL_S;
  const decayMs = Math.min(ring, room) * 1000;
  const hz = midiToHz(n.midi);
  for (const [multiple, type, relative, decay] of MELODY_PARTIALS) {
    tone(v, {
      type,
      from: hz * multiple,
      attackMs: MELODY_ATTACK_MS,
      decayMs: decayMs * decay,
      peak: peak * relative,
      lowpass: MELODY_LOWPASS_HZ,
    });
  }
}

// ------------------------------------------------------------------ pad

/** Each chord note is three triangles, at f and slightly above and below (a slow chorus). */
const PAD_DETUNE = [1, 1.004, 0.996] as const;
const PAD_ATTACK_S = 0.22;
const PAD_RELEASE_S = 0.35;
const PAD_LOWPASS_HZ = 1400;
const PAD_FINAL_LOWPASS_HZ = 2200;
const PAD_Q = 0.5;

function pad(v: Voice, n: PartNote): void {
  const t = v.t0;
  const peak = PEAK.padNote * MUSIC_MIX;
  const attackEnd = t + Math.min(PAD_ATTACK_S, n.duration / 2);
  const releaseStart = t + n.duration;
  const end = releaseStart + PAD_RELEASE_S;
  const lowpass = v.filter("lowpass", n.final ? PAD_FINAL_LOWPASS_HZ : PAD_LOWPASS_HZ, PAD_Q);
  const layer = v.gain(0);
  lowpass.connect(layer);
  layer.connect(v.out);
  v.env(layer.gain, [
    ["set", 0, t],
    ["lin", peak, attackEnd],
    ["lin", peak, releaseStart],
    ["exp", EXP_FLOOR, end],
  ]);
  const hz = midiToHz(n.midi);
  for (const detune of PAD_DETUNE) {
    const osc = v.osc("triangle", hz * detune);
    // A third each, so the three together peak at the note's level.
    const share = v.gain(1 / PAD_DETUNE.length);
    osc.connect(share);
    share.connect(lowpass);
    v.start(osc, t);
    v.stop(osc, end + STOP_TAIL_S);
  }
}

// ------------------------------------------------------------------ bass

const BASS_ATTACK_S = 0.006;
/** The decay to the sustain level takes this fraction of the note. */
const BASS_DECAY_FRACTION = 0.85;
const BASS_SUSTAIN = 0.4;
const BASS_RELEASE_S = 0.08;
/** The shortest release a short note gets (the engine's 15 ms rule). */
const BASS_MIN_RELEASE_S = 0.015;
const BASS_LOWPASS_HZ = 600;
/** Triangle and sine at 1 : 0.6, as shares of the bass peak. */
const BASS_LAYERS = [
  ["triangle", 1 / 1.6],
  ["sine", 0.6 / 1.6],
] as const;

function bass(v: Voice, n: PartNote): void {
  const t = v.t0;
  const peak = PEAK.bass * MUSIC_MIX;
  // The release ends a few ms before the written end: bass notes are often back to back.
  const end = t + n.duration - NOTE_GAP_S - STOP_TAIL_S;
  const decayEnd = Math.min(t + BASS_DECAY_FRACTION * n.duration, end - BASS_MIN_RELEASE_S);
  const releaseStart = Math.max(decayEnd, end - BASS_RELEASE_S);
  const lowpass = v.filter("lowpass", BASS_LOWPASS_HZ);
  const layer = v.gain(0);
  lowpass.connect(layer);
  layer.connect(v.out);
  v.env(layer.gain, [
    ["set", 0, t],
    ["lin", peak, t + BASS_ATTACK_S],
    ["exp", peak * BASS_SUSTAIN, decayEnd],
    ["lin", peak * BASS_SUSTAIN, releaseStart],
    ["exp", EXP_FLOOR, end],
  ]);
  const hz = midiToHz(n.midi);
  for (const [type, share] of BASS_LAYERS) {
    const osc = v.osc(type, hz);
    const gain = v.gain(share);
    osc.connect(gain);
    gain.connect(lowpass);
    v.start(osc, t);
    v.stop(osc, end + STOP_TAIL_S);
  }
}

// ------------------------------------------------------------------ drums

function kick(v: Voice, n: PartNote): void {
  tone(v, {
    type: "sine",
    from: 120,
    to: 45,
    sweepMs: 120,
    attackMs: 2,
    decayMs: 140,
    peak: (n.beat % 2 === 0 ? PEAK.kick : PEAK.kickExtra) * MUSIC_MIX,
  });
}

function snare(v: Voice): void {
  noiseBurst(v, {
    kind: "white",
    filter: [
      { type: "bandpass", from: 2800, q: 0.7 },
      { type: "lowpass", from: BRIGHT_LOWPASS_HZ },
    ],
    attackMs: 3,
    decayMs: 130,
    peak: PEAK.snare * MUSIC_MIX,
  });
}

/** The hat's peak: off-beats alternate loud (even beats) and soft; any other sixteenth is the shaker. */
function hatPeak(beat: number): number {
  if (beat % 1 !== 0.5) return PEAK.shaker;
  return Math.floor(beat) % 2 === 0 ? PEAK.hat : PEAK.hatSoft;
}

function hat(v: Voice, n: PartNote): void {
  noiseBurst(v, {
    kind: "white",
    filter: [
      { type: "highpass", from: 7000, q: 0.7 },
      { type: "lowpass", from: BRIGHT_LOWPASS_HZ, q: 0.7 },
    ],
    attackMs: 1,
    decayMs: 45,
    peak: hatPeak(n.beat) * MUSIC_MIX,
  });
}

const PARTS: Record<PartKind, (v: Voice, n: PartNote) => void> = {
  melody,
  pad,
  bass,
  kick,
  snare,
  hat,
};

/** Builds `note` on `v` (a child voice whose `t0` is the note's start). */
export function playPart(v: Voice, note: PartNote): void {
  PARTS[note.kind](v, note);
}
