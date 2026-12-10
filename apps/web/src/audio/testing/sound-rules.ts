import { expect } from "vitest";
import { createAudioEngine, oneShotRegistry } from "../engine";
import type { OneShotName, OneShotSynth, PlayOptions } from "../types";
import {
  createFakeContext,
  FakeBiquadFilterNode,
  FakeBufferSourceNode,
  FakeGainNode,
  FakeNode,
  FakeOscillatorNode,
  FakeSourceNode,
  type AutomationEvent,
  type FakeAudioContext,
} from "./fake-audio-context";

/** What one `playSound` call created. */
export interface PlayedSound {
  fake: FakeAudioContext;
  /** Every node of the last play: the voice's own (out, gate, maybe a panner) and then the synth's. */
  nodes: FakeNode[];
  /** Only the nodes the synth created (from the moment the engine called it). */
  synthNodes: FakeNode[];
  /** The voice's `out`, taken from the voice object the engine handed to the synth. */
  out: FakeGainNode;
  /** How many direct assignments `out.gain` had when the synth was called (set-up is excluded by position). */
  outAssignmentsAtStart: number;
  /** The voice's start time. */
  t0: number;
}

export interface PlaySoundOptions {
  random?: () => number;
  options?: PlayOptions;
  /** Plays the sound this many times on one engine and returns the last one (for `counter` alternation). Default 1. */
  calls?: number;
}

/** A deterministic random source (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plays `name` through a real engine on a fresh fake context (running, clock at 1 s so that a past
 * schedule can be told from a start at 0). The clock for rate limiting moves 1 s between calls.
 */
export async function playSound(
  name: OneShotName,
  { random = () => 0.5, options = {}, calls = 1 }: PlaySoundOptions = {},
): Promise<PlayedSound> {
  const harness = createFakeContext();
  let clock = 0;
  const engine = createAudioEngine({
    createContext: harness.createContext,
    now: () => clock,
    random,
  });
  await engine.unlock();
  const fake = harness.fake;
  fake.advance(1);
  const original = oneShotRegistry[name];
  expect(original, `no synth registered for ${name}`).toBeDefined();
  let mark: { out: FakeGainNode; synthStart: number; assignments: number } | undefined;
  oneShotRegistry[name] = (v, p) => {
    mark = {
      out: v.out as unknown as FakeGainNode,
      synthStart: fake.nodes.length,
      assignments: (v.out as unknown as FakeGainNode).gain.assignments.length,
    };
    (original as OneShotSynth)(v, p);
  };
  let before = 0;
  try {
    for (let i = 0; i < calls; i++) {
      clock += 1000;
      before = fake.nodes.length;
      expect(engine.play(name, options)).toBe(true);
    }
  } finally {
    oneShotRegistry[name] = original;
  }
  if (!mark) throw new Error("the engine never called the synth");
  const nodes = fake.nodes.slice(before);
  const synthNodes = fake.nodes.slice(mark.synthStart);
  if (!nodes.includes(mark.out))
    throw new Error("the voice's out is not among the nodes of this play");
  return {
    fake,
    nodes,
    synthNodes,
    out: mark.out,
    outAssignmentsAtStart: mark.assignments,
    t0: fake.currentTime,
  };
}

export const sourcesOf = (s: PlayedSound): FakeSourceNode[] =>
  s.nodes.filter((n): n is FakeSourceNode => n instanceof FakeSourceNode);
export const oscillatorsOf = (s: PlayedSound): FakeOscillatorNode[] =>
  s.nodes.filter((n): n is FakeOscillatorNode => n instanceof FakeOscillatorNode);
export const noiseSourcesOf = (s: PlayedSound): FakeBufferSourceNode[] =>
  s.nodes.filter((n): n is FakeBufferSourceNode => n instanceof FakeBufferSourceNode);
export const filtersOf = (s: PlayedSound): FakeBiquadFilterNode[] =>
  s.nodes.filter((n): n is FakeBiquadFilterNode => n instanceof FakeBiquadFilterNode);
/** The gain nodes the synth made with `voice.gain()` (created after the engine called the synth). */
export const layersOf = (s: PlayedSound): FakeGainNode[] =>
  s.synthNodes.filter((n): n is FakeGainNode => n instanceof FakeGainNode);

/** The first gain with automation downstream of `node` (its layer). */
export function layerOfSource(node: FakeNode): FakeGainNode | undefined {
  const queue: FakeNode[] = [node];
  while (queue.length > 0) {
    const next = queue.shift() as FakeNode;
    if (next instanceof FakeGainNode && next.gain.events.length > 0) return next;
    for (const c of next.connections) if (c instanceof FakeNode) queue.push(c);
  }
  return undefined;
}

/** The largest value an envelope reaches. */
export function peakOf(layer: FakeGainNode): number {
  return Math.max(0, ...layer.gain.events.map((e) => ("value" in e ? e.value : 0)));
}

/**
 * Everything observable about a played sound: per node, its kind, its frequency, every automation
 * event of every param, and for sources the start time, stop time and noise offset. Two plays with the
 * same seed must give equal logs.
 */
export function soundEventLog(s: PlayedSound): unknown[] {
  return s.nodes.map((n) => ({
    kind: n.kind,
    frequency:
      n instanceof FakeOscillatorNode || n instanceof FakeBiquadFilterNode
        ? n.frequency.value
        : null,
    params: n.params().map((p) => p.events),
    source:
      n instanceof FakeSourceNode
        ? { start: n.startedAt, stop: n.stoppedAt, offset: n.offset }
        : null,
  }));
}

function rule(name: string, ok: boolean, detail: string): void {
  if (!ok) throw new Error(`sound rule "${name}" broken: ${detail}`);
}

const FLOOR = 0.0001;
const hasValue = (e: AutomationEvent): e is Extract<AutomationEvent, { value: number }> =>
  "value" in e;

function checkAnchoring(s: PlayedSound): void {
  for (const node of s.nodes) {
    for (const param of node.params()) {
      const ev = param.events;
      if (ev.length > 0) {
        rule(
          "anchored ramps",
          ev[0]?.type === "setValueAtTime",
          `${param.name} of a ${node.kind} starts with ${ev[0]?.type}`,
        );
      }
      ev.forEach((e, i) => {
        if (e.type !== "linearRampToValueAtTime" && e.type !== "exponentialRampToValueAtTime")
          return;
        const prev = ev[i - 1];
        rule(
          "anchored ramps",
          prev !== undefined && "time" in prev && prev.time <= e.time,
          `a ramp on ${param.name} of a ${node.kind} starts after it ends`,
        );
        if (e.type === "exponentialRampToValueAtTime") {
          rule("positive exponential endpoints", e.value >= FLOOR, `exp ramp to ${e.value}`);
          const ok =
            prev !== undefined &&
            hasValue(prev) &&
            prev.value >= FLOOR &&
            (prev.type === "setValueAtTime" ||
              prev.type === "linearRampToValueAtTime" ||
              prev.type === "exponentialRampToValueAtTime");
          rule(
            "positive exponential endpoints",
            ok,
            `exp ramp on ${param.name} starts from a missing or sub-floor value`,
          );
        }
      });
    }
  }
}

function checkSources(s: PlayedSound, maxSeconds: number): void {
  const sources = sourcesOf(s);
  rule("sources", sources.length > 0, "no oscillator or noise source");
  let lastStop = 0;
  for (const src of sources) {
    rule("sources started", src.started, "a source was created but never started");
    rule(
      "sources stopped",
      src.stoppedAt !== null && Number.isFinite(src.stoppedAt),
      "a started source is never stopped",
    );
    const stop = src.stoppedAt as number;
    lastStop = Math.max(lastStop, stop);
    const layer = layerOfSource(src);
    rule(
      "sources stopped after the envelope floor",
      layer !== undefined,
      "a source has no enveloped layer gain",
    );
    const end = Math.max(...(layer as FakeGainNode).gain.events.map((e) => e.time));
    rule(
      "sources stopped after the envelope floor",
      stop >= end,
      `stopped at ${stop}, envelope ends at ${end}`,
    );
    rule(
      "nothing in the past",
      (src.startedAt as number) >= s.t0,
      `source starts at ${src.startedAt}, voice at ${s.t0}`,
    );
  }
  rule(
    "length",
    lastStop - s.t0 <= maxSeconds,
    `last stop ${(lastStop - s.t0).toFixed(3)} s after the start, limit ${maxSeconds}`,
  );
}

function checkTimes(s: PlayedSound): void {
  for (const node of s.nodes) {
    for (const param of node.params()) {
      for (const e of param.events) {
        rule(
          "nothing in the past",
          e.time >= s.t0,
          `an event at ${e.time} on ${param.name}, voice at ${s.t0}`,
        );
      }
    }
  }
}

function checkFrequencies(s: PlayedSound): void {
  for (const n of s.nodes) {
    if (!(n instanceof FakeOscillatorNode || n instanceof FakeBiquadFilterNode)) continue;
    const values = [n.frequency.value, ...n.frequency.events.filter(hasValue).map((e) => e.value)];
    for (const f of values)
      rule("frequency range", f >= 20 && f <= 20000, `${f} Hz on a ${n.kind}`);
  }
}

/** Every path from `node` to `out`, as the product of the gains along it (filters and sources count 1). */
function pathLevels(node: FakeNode, out: FakeNode, seen: Set<FakeNode>): number[] {
  if (node === out) return [1];
  if (seen.has(node)) return [];
  seen.add(node);
  const own =
    node instanceof FakeGainNode
      ? node.gain.events.length > 0
        ? peakOf(node)
        : node.gain.value
      : 1;
  const levels: number[] = [];
  for (const c of node.connections) {
    if (c instanceof FakeNode) for (const l of pathLevels(c, out, seen)) levels.push(l * own);
  }
  seen.delete(node);
  return levels;
}

function checkLevels(s: PlayedSound): void {
  const out = s.out;
  rule(
    "out untouched",
    out.gain.events.length === 0 && out.gain.assignments.length === s.outAssignmentsAtStart,
    "the voice's out.gain was automated or assigned after the voice was created",
  );
  for (const node of s.synthNodes) {
    rule(
      "everything reaches out",
      pathLevels(node, out, new Set()).length > 0,
      `a ${node.kind} node never reaches the voice's out`,
    );
  }
  let sum = 0;
  for (const src of sourcesOf(s)) for (const l of pathLevels(src, out, new Set())) sum += l;
  rule("summed peak", sum <= 1 + 1e-9, `source paths sum to ${sum} at out`);
}

/** `nodes` pins the exact node count (voice set-up included); `maxNodes` only bounds it. */
export type SoundLimits = { maxSeconds: number } & (
  { nodes: number; maxNodes?: undefined } | { maxNodes: number; nodes?: undefined }
);

/** Frequencies of every oscillator and filter (start values), in creation order. */
export function frequencyLog(s: PlayedSound): number[] {
  return s.synthNodes.flatMap((n) =>
    n instanceof FakeOscillatorNode || n instanceof FakeBiquadFilterNode ? [n.frequency.value] : [],
  );
}

/**
 * Checks every rule a one-shot must obey, from the fake context's logs. Throws an Error naming the
 * broken rule. Plays `name` several times on fresh engines:
 * - Rule names (in the error message): "anchored ramps", "positive exponential endpoints", "sources",
 *   "sources started", "sources stopped", "sources stopped after the envelope floor", "nothing in the
 *   past", "length", "frequency range", "out untouched", "everything reaches out", "summed peak",
 *   "node count", "gain scaling".
 * - gain 1: anchored ramps (first event of each param is a set; every ramp starts at or after the
 *   previous event), exponential ramps start from and end at >= 0.0001, every source is started and
 *   stopped at a finite time not before its layer's envelope ends and no later than `maxSeconds`
 *   after the start, nothing scheduled before the voice's start, frequencies within 20 Hz to 20 kHz,
 *   `nodes` exactly (or at most `maxNodes`) nodes, no automation or assignment of `out.gain` after the synth starts, every synth node reaches `out`, and the level summed over all source-to-out paths (gains multiplied along a path) at most 1.0.
 * - random 0 and ~1 at pitch 0.5 and 2: frequencies stay within 20 Hz to 20 kHz.
 * - gain 0.5 and 0: every layer's peak is half of the gain 1 peak, and at gain 0 no layer exceeds 0.0001.
 */
export async function expectSoundRules(name: OneShotName, limits: SoundLimits): Promise<void> {
  const full = await playSound(name);
  checkAnchoring(full);
  checkSources(full, limits.maxSeconds);
  checkTimes(full);
  checkFrequencies(full);
  checkLevels(full);
  if (limits.nodes !== undefined) {
    rule(
      "node count",
      full.nodes.length === limits.nodes,
      `${full.nodes.length} nodes, expected exactly ${limits.nodes}`,
    );
  } else {
    rule(
      "node count",
      full.nodes.length <= limits.maxNodes,
      `${full.nodes.length} nodes, limit ${limits.maxNodes}`,
    );
  }

  for (const random of [() => 0, () => 0.999999]) {
    for (const pitch of [0.5, 2]) {
      checkFrequencies(await playSound(name, { random, options: { pitch } }));
    }
  }

  const fullPeaks = layersOf(full).map(peakOf);
  const halfLayers = layersOf(await playSound(name, { options: { gain: 0.5 } }));
  rule("gain scaling", halfLayers.length === fullPeaks.length, "layer count changes with gain");
  halfLayers.forEach((layer, i) =>
    rule(
      "gain scaling",
      Math.abs(peakOf(layer) - (fullPeaks[i] as number) / 2) < 1e-9,
      `layer ${i} peak ${peakOf(layer)} at gain 0.5, ${fullPeaks[i]} at gain 1`,
    ),
  );
  for (const layer of layersOf(await playSound(name, { options: { gain: 0 } }))) {
    rule("gain scaling", peakOf(layer) <= FLOOR, `a layer reaches ${peakOf(layer)} at gain 0`);
  }
}
