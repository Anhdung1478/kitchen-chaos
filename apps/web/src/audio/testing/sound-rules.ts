import { expect } from "vitest";
import { createAudioEngine, oneShotRegistry } from "../engine";
import type { NoiseBuffers, OneShotName, OneShotSynth, PlayOptions } from "../types";
import { NOISE_MAX_OFFSET_S } from "../voice";
import {
  createFakeContext,
  FakeBiquadFilterNode,
  FakeBufferSourceNode,
  FakeGainNode,
  FakeNode,
  FakeOscillatorNode,
  FakeParam,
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
  /** The engine's noise buffers (to tell which kind a noise source plays). */
  noise: NoiseBuffers;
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
  let mark:
    { out: FakeGainNode; synthStart: number; assignments: number; noise: NoiseBuffers } | undefined;
  oneShotRegistry[name] = (v, p) => {
    mark = {
      out: v.out as unknown as FakeGainNode,
      synthStart: fake.nodes.length,
      assignments: (v.out as unknown as FakeGainNode).gain.assignments.length,
      noise: p.noise,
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
    noise: mark.noise,
  };
}

export const sourcesOf = (s: Pick<PlayedSound, "nodes">): FakeSourceNode[] =>
  s.nodes.filter((n): n is FakeSourceNode => n instanceof FakeSourceNode);
export const oscillatorsOf = (s: Pick<PlayedSound, "nodes">): FakeOscillatorNode[] =>
  s.nodes.filter((n): n is FakeOscillatorNode => n instanceof FakeOscillatorNode);
export const noiseSourcesOf = (s: Pick<PlayedSound, "nodes">): FakeBufferSourceNode[] =>
  s.nodes.filter((n): n is FakeBufferSourceNode => n instanceof FakeBufferSourceNode);
export const filtersOf = (s: Pick<PlayedSound, "nodes">): FakeBiquadFilterNode[] =>
  s.nodes.filter((n): n is FakeBiquadFilterNode => n instanceof FakeBiquadFilterNode);
/** The gain nodes the synth made with `voice.gain()` (created after the engine called the synth). */
export const layersOf = (s: Pick<PlayedSound, "synthNodes">): FakeGainNode[] =>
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
export function soundEventLog(s: Pick<PlayedSound, "nodes">): unknown[] {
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

function checkAnchoring(s: SoundGraph): void {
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

/**
 * The "noise fits its buffer" rule: a noise source that does not loop must not outlive its buffer at
 * the largest random offset it can start at, or it falls silent in mid-envelope with a click.
 */
export function checkNoiseFitsBuffer(s: Pick<SoundGraph, "nodes">): void {
  for (const src of s.nodes) {
    if (!(src instanceof FakeBufferSourceNode) || src.loop) continue;
    const seconds = (src.stoppedAt ?? Infinity) - (src.startedAt ?? 0);
    const duration = src.buffer?.duration ?? 0;
    rule(
      "noise fits its buffer",
      NOISE_MAX_OFFSET_S + seconds <= duration + 1e-9,
      `${seconds.toFixed(3)} s from an offset of up to ${NOISE_MAX_OFFSET_S} s in a ${duration} s buffer`,
    );
  }
}

function checkTimes(s: SoundGraph): void {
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

function checkFrequencies(s: SoundGraph): void {
  for (const n of s.nodes) {
    if (!(n instanceof FakeOscillatorNode || n instanceof FakeBiquadFilterNode)) continue;
    const values = [n.frequency.value, ...n.frequency.events.filter(hasValue).map((e) => e.value)];
    // An LFO (an oscillator that only drives params) runs below the audio range: it must be positive.
    const low = isModulator(n, s.out) ? Number.MIN_VALUE : 20;
    for (const f of values)
      rule("frequency range", f >= low && f <= 20000, `${f} Hz on a ${n.kind}`);
  }
}

/** The parts of a played sound the graph rules read (a loop's graph can be described the same way). */
export type SoundGraph = Pick<
  PlayedSound,
  "nodes" | "synthNodes" | "out" | "outAssignmentsAtStart" | "t0"
>;

/** When a gain is sounding, as a half-open interval [from, to) in seconds. */
interface Span {
  from: number;
  to: number;
}

const ALWAYS: Span = { from: -Infinity, to: Infinity };

/**
 * When an automated gain is active: from the start of the ramp that leads to its first value above the
 * floor (or that event's own time if it is a "set" or a setTarget) until the first set or ramp at or below
 * the floor after its last value above it; Infinity if its envelope never returns to the floor. A gain
 * that never rises above the floor counts as active throughout (at its tiny peak). A plain value above
 * the floor (held from the start until the first event) makes the gain active from the start.
 */
export function activeSpan(param: FakeParam): Span {
  const ev = param.events.filter(hasValue);
  const first = ev.findIndex((e) => e.value > FLOOR);
  if (first < 0) return ALWAYS;
  const rise = ev[first] as (typeof ev)[number];
  const before = ev[first - 1];
  const isRamp =
    rise.type === "linearRampToValueAtTime" || rise.type === "exponentialRampToValueAtTime";
  const from = param.value > FLOOR ? -Infinity : isRamp && before ? before.time : rise.time;
  let last = first;
  ev.forEach((e, i) => {
    if (e.value > FLOOR) last = i;
  });
  const back = ev.slice(last + 1).find((e) => e.value <= FLOOR && e.type !== "setTargetAtTime");
  return { from, to: back ? back.time : Infinity };
}

/** The params of `nodes`, mapped to the node that owns each. */
function paramOwners(nodes: readonly FakeNode[]): Map<FakeParam, FakeNode> {
  const owners = new Map<FakeParam, FakeNode>();
  for (const node of nodes) for (const param of node.params()) owners.set(param, node);
  return owners;
}

/**
 * How far modulators can push each param above its own value: the sum, over the nodes connected to the
 * param, of their gain (a gain node fed by a unit-amplitude oscillator, the LFO pattern) or 1.
 */
function modulationDepths(nodes: readonly FakeNode[]): Map<FakeParam, number> {
  const depths = new Map<FakeParam, number>();
  for (const node of nodes) {
    for (const c of node.connections) {
      if (!(c instanceof FakeParam)) continue;
      const depth =
        node instanceof FakeGainNode
          ? Math.abs(node.gain.events.length > 0 ? peakOf(node) : node.gain.value)
          : 1;
      depths.set(c, (depths.get(c) ?? 0) + depth);
    }
  }
  return depths;
}

/** A source-to-out path: the product of the gains along it and when all of them are active. */
interface PathLevel extends Span {
  level: number;
}

/**
 * Every path from `node` to `out`: the product of the gains along it (an automated gain counts its peak
 * or its plain value if larger,
 * a fixed gain its value, each plus any modulation depth on it; filters and sources count 1) and the
 * intersection of the active spans of its automated gains.
 */
function pathLevels(
  node: FakeNode,
  out: FakeNode,
  seen: Set<FakeNode>,
  depths: ReadonlyMap<FakeParam, number> = new Map(),
): PathLevel[] {
  if (node === out) return [{ level: 1, ...ALWAYS }];
  if (seen.has(node)) return [];
  seen.add(node);
  let own = 1;
  let span = ALWAYS;
  if (node instanceof FakeGainNode) {
    const automated = node.gain.events.length > 0;
    // An automated gain holds its plain value until its first event, so that counts too.
    const peak = automated ? Math.max(peakOf(node), node.gain.value) : node.gain.value;
    own = peak + (depths.get(node.gain) ?? 0);
    if (automated) span = activeSpan(node.gain);
  }
  const levels: PathLevel[] = [];
  for (const c of node.connections) {
    if (!(c instanceof FakeNode)) continue;
    for (const l of pathLevels(c, out, seen, depths)) {
      levels.push({
        level: l.level * own,
        from: Math.max(l.from, span.from),
        to: Math.min(l.to, span.to),
      });
    }
  }
  seen.delete(node);
  return levels;
}

/** True if `node` is `out`, feeds a node that reaches it, or feeds a param of a node that reaches it. */
function reachesOut(
  node: FakeNode,
  out: FakeNode,
  owners: ReadonlyMap<FakeParam, FakeNode>,
  seen: Set<FakeNode> = new Set(),
): boolean {
  if (node === out) return true;
  if (seen.has(node)) return false;
  seen.add(node);
  return node.connections.some((c) => {
    const next = c instanceof FakeNode ? c : owners.get(c);
    return next !== undefined && reachesOut(next, out, owners, seen);
  });
}

/** Oscillators with no audio path to `out` that only drive params (LFOs). */
function isModulator(node: FakeNode, out: FakeNode): boolean {
  return node instanceof FakeOscillatorNode && pathLevels(node, out, new Set()).length === 0;
}

/**
 * The "summed peak" rule, time-aware: at no instant does the sum of the levels of the source-to-out
 * paths active at that instant exceed 1.0. A path is active while every automated gain on it is (see
 * `activeSpan`), and never after its source's stop time. Notes that never overlap are not added.
 */
export function checkSummedPeak(s: SoundGraph): void {
  const depths = modulationDepths(s.nodes);
  const spans: PathLevel[] = [];
  for (const src of s.nodes) {
    if (!(src instanceof FakeSourceNode)) continue;
    const stop = src.stoppedAt ?? Infinity;
    for (const l of pathLevels(src, s.out, new Set(), depths)) {
      const span = { ...l, to: Math.min(l.to, stop) };
      if (span.from < span.to) spans.push(span);
    }
  }
  let worst = 0;
  let worstAt = 0;
  for (const { from: t } of spans) {
    let sum = 0;
    for (const b of spans) if (b.from <= t && t < b.to) sum += b.level;
    if (sum > worst) {
      worst = sum;
      worstAt = t;
    }
  }
  rule(
    "summed peak",
    worst <= 1 + 1e-9,
    `paths active together sum to ${worst} at out (at ${worstAt.toFixed(4)} s)`,
  );
}

function checkLevels(s: SoundGraph): void {
  const out = s.out;
  rule(
    "out untouched",
    out.gain.events.length === 0 && out.gain.assignments.length === s.outAssignmentsAtStart,
    "the voice's out.gain was automated or assigned after the voice was created",
  );
  const owners = paramOwners(s.nodes);
  for (const node of s.synthNodes) {
    rule(
      "everything reaches out",
      reachesOut(node, out, owners),
      `a ${node.kind} node never reaches the voice's out`,
    );
  }
  checkSummedPeak(s);
}

/**
 * The graph rules that do not depend on a one-shot's ending, for any sound graph (a loop's too): "anchored
 * ramps", "positive exponential endpoints", "nothing in the past" (params), "frequency range", "out
 * untouched", "everything reaches out" and the time-aware "summed peak".
 */
export function checkGraphRules(s: SoundGraph): void {
  checkAnchoring(s);
  checkTimes(s);
  checkFrequencies(s);
  checkLevels(s);
  checkNoiseFitsBuffer(s);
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
 *   "node count", "gain scaling", "noise fits its buffer".
 * - gain 1: anchored ramps (first event of each param is a set; every ramp starts at or after the
 *   previous event), exponential ramps start from and end at >= 0.0001, every source is started and
 *   stopped at a finite time not before its layer's envelope ends and no later than `maxSeconds`
 *   after the start, nothing scheduled before the voice's start, frequencies within 20 Hz to 20 kHz,
 *   `nodes` exactly (or at most `maxNodes`) nodes, no automation or assignment of `out.gain` after the synth starts, every synth node reaches `out` (directly or by modulating a param of a node that does), and at no instant do the levels of the source-to-out paths active at that instant (gains multiplied along a path) sum above 1.0 (see `checkSummedPeak`).
 * - random 0 and ~1 at pitch 0.5 and 2: frequencies stay within 20 Hz to 20 kHz.
 * - gain 0.5 and 0: every layer's peak is half of the gain 1 peak, and at gain 0 no layer exceeds 0.0001.
 */
export async function expectSoundRules(name: OneShotName, limits: SoundLimits): Promise<void> {
  const full = await playSound(name);
  checkAnchoring(full);
  checkSources(full, limits.maxSeconds);
  checkNoiseFitsBuffer(full);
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
