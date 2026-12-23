import { describe, expect, it } from "vitest";
import { filterRow, glide, primitiveRow } from "../testing/recipe-table";
import { describeOneShots, type OneShotSpec } from "../testing/one-shot-suite";
import { layerOfSource, noiseSourcesOf, oscillatorsOf, playSound } from "../testing/sound-rules";

/** When each creak of the plank starts, in seconds. */
const PULSES = [0, 0.09, 0.17, 0.26, 0.36, 0.47, 0.58];

const SOUNDS: OneShotSpec[] = [
  {
    name: "plankCreak",
    level: 0.3,
    seconds: 0.65,
    nodes: 8,
    jittered: true,
    rows: [
      {
        source: "sawtooth",
        freq: glide(0, 95, 135, 0.65),
        start: 0,
        stop: 0.65 + 0.015,
        nodes: [
          filterRow("bandpass", 850, 4),
          {
            node: "gain",
            value: PULSES.flatMap((at) => [
              ["set", 0, at] as const,
              ["lin", 0.3, at + 0.012] as const,
              ["exp", 0.0001, at + 0.07] as const,
            ]),
          },
        ],
      },
      primitiveRow({
        source: "brown",
        loop: true,
        at: 0,
        attack: 0.1,
        decay: 0.55,
        peak: 0.3 * 0.5,
        filters: [filterRow("lowpass", 450)],
      }),
    ],
  },
  {
    name: "plankLock",
    level: 0.4,
    seconds: 0.113,
    nodes: 10,
    jittered: true,
    rows: [
      primitiveRow({
        source: "sine",
        freq: glide(0, 170, 90, 0.08),
        at: 0,
        attack: 0.003,
        decay: 0.11,
        peak: 0.4,
      }),
      primitiveRow({
        source: "triangle",
        freq: 330,
        at: 0,
        attack: 0.003,
        decay: 0.05,
        peak: 0.4 * 0.5,
        filters: [filterRow("lowpass", 8000)],
      }),
      primitiveRow({
        source: "white",
        at: 0,
        attack: 0.003,
        decay: 0.025,
        peak: 0.4 * 0.35,
        filters: [filterRow("lowpass", 2200)],
      }),
    ],
  },
];

describe("sky sounds", () => {
  describeOneShots(SOUNDS);

  it("plankCreak ends before the plank's quarter turn does (0.8 s)", async () => {
    const s = await playSound("plankCreak");
    for (const source of [...oscillatorsOf(s), ...noiseSourcesOf(s)]) {
      expect((source.stoppedAt as number) - s.t0).toBeLessThan(0.8);
      expect(layerOfSource(source)).toBeDefined();
    }
  });
});
