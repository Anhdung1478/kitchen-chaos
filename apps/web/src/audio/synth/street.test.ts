import { describe } from "vitest";
import { envelope, filterRow, glide, primitiveRow, type PathRow } from "../testing/recipe-table";
import { describeOneShots, type OneShotSpec } from "../testing/one-shot-suite";

/** One held horn voice: triangle through a low-pass, up in 12 ms, held to 100 ms, gone at 140 ms. */
const horn = (hz: number, at: number, peak: number): PathRow => ({
  source: "triangle",
  freq: hz,
  start: at,
  stop: at + 0.14 + 0.015,
  nodes: [
    filterRow("lowpass", 2200),
    {
      node: "gain",
      value: [
        ["set", 0, at],
        ["lin", peak, at + 0.012],
        ["set", peak, at + 0.1],
        ["exp", 0.0001, at + 0.14],
      ],
    },
  ],
});

const SOUNDS: OneShotSpec[] = [
  {
    name: "carHorn",
    level: 0.35,
    seconds: 0.31,
    nodes: 14,
    rows: [0, 0.17].flatMap((at) => [horn(415, at, 0.35), horn(523, at, 0.35 * 0.6)]),
  },
  {
    name: "carPass",
    level: 0.35,
    seconds: 0.85,
    nodes: 8,
    rows: [
      primitiveRow({
        source: "pink",
        loop: true,
        at: 0,
        attack: 0.3,
        decay: 0.55,
        peak: 0.35,
        filters: [filterRow("bandpass", glide(0, 1400, 350, 0.85), 1.2)],
      }),
      primitiveRow({
        source: "triangle",
        freq: glide(0, 130, 80, 0.85),
        at: 0,
        attack: 0.3,
        decay: 0.55,
        peak: 0.35 * 0.7,
        filters: [filterRow("lowpass", 600)],
      }),
    ],
  },
  {
    name: "knockout",
    level: 0.55,
    seconds: 0.45,
    nodes: 9,
    rows: [
      primitiveRow({
        source: "sine",
        freq: glide(0, 170, 60, 0.12),
        at: 0,
        attack: 0.003,
        decay: 0.12,
        peak: 0.55 * 0.7,
      }),
      primitiveRow({
        source: "brown",
        at: 0,
        attack: 0.003,
        decay: 0.09,
        peak: 0.55 * 0.4,
        filters: [filterRow("lowpass", 700)],
      }),
      primitiveRow({
        source: "sine",
        freq: glide(0.05, 900, 220, 0.38),
        at: 0.05,
        attack: 0.01,
        decay: 0.39,
        peak: 0.55 * 0.6,
      }),
    ],
  },
  {
    name: "chefBack",
    level: 0.4,
    seconds: 0.343,
    nodes: 8,
    rows: [523, 659, 784].map((freq, i) =>
      primitiveRow({
        source: "sine",
        freq,
        at: 0.07 * i,
        attack: 0.004,
        decay: i === 2 ? 0.2 : 0.11,
        peak: 0.4,
      }),
    ),
  },
  {
    name: "walkerStep",
    level: 0.12,
    seconds: 0.053,
    nodes: 7,
    jittered: true,
    rows: [
      primitiveRow({
        source: "sine",
        freq: glide(0, 120, 65, 0.05),
        at: 0,
        attack: 0.003,
        decay: 0.05,
        peak: 0.12,
      }),
      {
        source: "brown",
        start: 0,
        stop: 0.038 + 0.015,
        nodes: [
          filterRow("lowpass", 600, 0.7),
          { node: "gain", value: envelope(0, 0.003, 0.035, 0.12 * 0.5) },
        ],
      },
    ],
  },
];

describe("street sounds", () => describeOneShots(SOUNDS));
