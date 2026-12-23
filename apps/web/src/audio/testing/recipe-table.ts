/**
 * Recipe tables: a sound's graph written out as literal rows, one per path from a source to the voice's
 * `out`, so a test can pin every level, frequency, filter, envelope time and LFO of a recipe.
 *
 * Usage: play the sound with `random: () => 0.5` (every `j(x, p)` is then exactly `x`), then
 * `expectRecipe(played, rows)` with the rows written from the recipe. Times are seconds after the
 * voice's `t0`. Numbers are compared to 6 decimals.
 */
import { expect } from "vitest";
import type { NoiseBuffers } from "../types";
import {
  FakeBiquadFilterNode,
  FakeBufferSourceNode,
  FakeGainNode,
  type FakeNode,
  FakeOscillatorNode,
  FakeParam,
  FakeSourceNode,
} from "./fake-audio-context";
import type { SoundGraph } from "./sound-rules";

/** One automation point: kind, value, seconds after t0. */
export type ParamEvent = readonly [
  kind: "set" | "lin" | "exp" | "target",
  value: number,
  at: number,
];

/** A param as a row shows it: its plain value if it has no automation, else its automation. */
export type ParamRow = number | readonly ParamEvent[];

/** An LFO (or any node) feeding a param: its rate (oscillator frequency) and depth (its gain). */
export interface ModulatorRow {
  rate: number | null;
  depth: number;
}

export interface NodeRow {
  node: "gain" | BiquadFilterType;
  /** A gain's gain, or a filter's cutoff or centre. */
  value: ParamRow;
  /** Filters only. */
  q?: number;
  /** Only when something modulates `value`'s param. */
  lfo?: readonly ModulatorRow[];
}

export interface PathRow {
  /** The oscillator type, or the noise kind. */
  source: OscillatorType | "white" | "pink" | "brown";
  /** Oscillators only. */
  freq?: ParamRow;
  /** Looping noise only. */
  loop?: true;
  start: number;
  /** Null if never stopped. */
  stop: number | null;
  /** The nodes from the source to `out`, in order. */
  nodes: readonly NodeRow[];
}

const KIND: Record<string, ParamEvent[0]> = {
  setValueAtTime: "set",
  linearRampToValueAtTime: "lin",
  exponentialRampToValueAtTime: "exp",
  setTargetAtTime: "target",
};

function paramRow(param: FakeParam, t0: number): ParamRow {
  if (param.events.length === 0) return param.value;
  return param.events.flatMap((e): ParamEvent[] => {
    const kind = KIND[e.type];
    return kind && "value" in e ? [[kind, e.value, e.time - t0]] : [];
  });
}

function sourceName(src: FakeSourceNode, noise: NoiseBuffers): PathRow["source"] {
  if (src instanceof FakeOscillatorNode) return src.type;
  const buffer = (src as FakeBufferSourceNode).buffer as unknown;
  if (buffer === noise.white) return "white";
  if (buffer === noise.pink) return "pink";
  if (buffer === noise.brown) return "brown";
  throw new Error("a noise source plays an unknown buffer");
}

/**
 * The rows of a sound graph: for every source among `g.synthNodes` (in creation order) and every path
 * from it to `g.out` (in connection order), one row. LFOs have no path to `out`: they appear as `lfo`
 * on the param they drive.
 */
export function recipeRows(g: SoundGraph, noise: NoiseBuffers): PathRow[] {
  const all = [...g.nodes, ...g.synthNodes.filter((n) => !g.nodes.includes(n))];
  const modulators = (param: FakeParam): ModulatorRow[] =>
    all
      .filter((n) => n.connections.includes(param))
      .map((n) => {
        const feed = all.find((m) => m.connections.includes(n));
        return {
          rate: feed instanceof FakeOscillatorNode ? feed.frequency.value : null,
          depth: n instanceof FakeGainNode ? n.gain.value : 1,
        };
      });
  const describe = (n: FakeNode): NodeRow => {
    const param =
      n instanceof FakeGainNode
        ? n.gain
        : n instanceof FakeBiquadFilterNode
          ? n.frequency
          : undefined;
    if (!param) throw new Error(`a ${n.kind} node on a path to out`);
    const row: NodeRow = {
      node: n instanceof FakeBiquadFilterNode ? n.type : "gain",
      value: paramRow(param, g.t0),
      ...(n instanceof FakeBiquadFilterNode ? { q: n.Q.value } : {}),
    };
    const lfo = modulators(param);
    return lfo.length > 0 ? { ...row, lfo } : row;
  };
  const paths = (n: FakeNode, seen: Set<FakeNode>): FakeNode[][] => {
    if (n === g.out) return [[]];
    if (seen.has(n)) return [];
    seen.add(n);
    const found = n.connections.flatMap((c) =>
      c instanceof FakeParam ? [] : paths(c as FakeNode, seen).map((rest) => [n, ...rest]),
    );
    seen.delete(n);
    return found;
  };
  const rows: PathRow[] = [];
  for (const src of g.synthNodes) {
    if (!(src instanceof FakeSourceNode)) continue;
    for (const path of paths(src, new Set())) {
      rows.push({
        source: sourceName(src, noise),
        ...(src instanceof FakeOscillatorNode ? { freq: paramRow(src.frequency, g.t0) } : {}),
        ...(src instanceof FakeBufferSourceNode && src.loop ? { loop: true as const } : {}),
        start: (src.startedAt as number) - g.t0,
        stop: src.stoppedAt === null ? null : src.stoppedAt - g.t0,
        nodes: path.slice(1).map(describe),
      });
    }
  }
  return rows;
}

/** Rounds every number to 6 decimals (and -0 to 0), deeply, so rows compare by value. */
export function rounded<T>(value: T): T {
  if (typeof value === "number") return (Math.round(value * 1e6) / 1e6 || 0) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => rounded(v)) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)])) as T;
  }
  return value;
}

/** Asserts that the graph's rows are exactly `rows` (to 6 decimals). */
export function expectRecipe(g: SoundGraph, noise: NoiseBuffers, rows: readonly PathRow[]): void {
  expect(rounded(recipeRows(g, noise))).toEqual(rounded(rows));
}

// ------------------------------------------------------------------ row builders (the primitives' shape)

/** The envelope `tone` and `noiseBurst` write: silent at `at`, a linear attack (at least 3 ms) to `peak`, exponential to the floor `decay` s later. */
export function envelope(at: number, attack: number, decay: number, peak: number): ParamEvent[] {
  const top = at + Math.max(0.003, attack);
  return [
    ["set", 0, at],
    ["lin", peak, top],
    ["exp", 0.0001, top + decay],
  ];
}

/** An exponential glide from `from` at `at` to `to` over `over` s. */
export function glide(at: number, from: number, to: number, over: number): ParamEvent[] {
  return [
    ["set", from, at],
    ["exp", to, at + over],
  ];
}

export interface PrimitiveRow {
  source: PathRow["source"];
  /** Oscillators: a fixed frequency or a glide. */
  freq?: ParamRow;
  at: number;
  attack: number;
  decay: number;
  peak: number;
  /** Looping noise only. */
  loop?: true;
  /** Filters before the layer gain, as rows. */
  filters?: readonly NodeRow[];
}

/** The row of one `tone` or `noiseBurst` layer: its stop is 15 ms after the envelope's floor. */
export function primitiveRow(o: PrimitiveRow): PathRow {
  const env = envelope(o.at, o.attack, o.decay, o.peak);
  const floorAt = (env[2] as ParamEvent)[2];
  return {
    source: o.source,
    ...(o.freq !== undefined ? { freq: o.freq } : {}),
    ...(o.loop ? { loop: o.loop } : {}),
    start: o.at,
    stop: floorAt + 0.015,
    nodes: [...(o.filters ?? []), { node: "gain", value: env }],
  };
}

/** A filter row with the fake's default Q of 1 unless given. */
export function filterRow(node: BiquadFilterType, value: ParamRow, q = 1): NodeRow {
  return { node, value, q };
}
