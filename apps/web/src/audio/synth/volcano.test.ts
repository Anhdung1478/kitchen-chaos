import { describe, expect, it } from "vitest";
import { filterRow, glide, primitiveRow } from "../testing/recipe-table";
import { describeOneShots, type OneShotSpec } from "../testing/one-shot-suite";
import { noiseSourcesOf, oscillatorsOf, playSound } from "../testing/sound-rules";

const SOUNDS: OneShotSpec[] = [
  {
    name: "rumble",
    level: 0.7,
    seconds: 3,
    nodes: 14,
    rows: [
      primitiveRow({
        source: "brown",
        loop: true,
        at: 0,
        attack: 0.9,
        decay: 2.1,
        peak: 0.7 * 0.8,
        filters: [filterRow("lowpass", 320)],
      }),
      primitiveRow({
        source: "triangle",
        freq: glide(0, 70, 48, 3),
        at: 0,
        attack: 0.9,
        decay: 2.1,
        peak: 0.7 * 0.35,
        filters: [filterRow("lowpass", 220)],
      }),
      ...[0.6, 1.7].map((at) =>
        primitiveRow({
          source: "brown",
          at,
          attack: 0.03,
          decay: 0.35,
          peak: 0.7 * 0.25,
          filters: [filterRow("lowpass", 600)],
        }),
      ),
    ],
  },
  {
    name: "emberLand",
    level: 0.45,
    seconds: 0.35,
    nodes: 11,
    jittered: true,
    rows: [
      primitiveRow({
        source: "sine",
        freq: glide(0, 160, 55, 0.12),
        at: 0,
        attack: 0.003,
        decay: 0.15,
        peak: 0.45 * 0.8,
      }),
      primitiveRow({
        source: "brown",
        at: 0,
        attack: 0.003,
        decay: 0.09,
        peak: 0.45 * 0.5,
        filters: [filterRow("lowpass", 900)],
      }),
      primitiveRow({
        source: "white",
        at: 0.03,
        attack: 0.02,
        decay: 0.3,
        peak: 0.45 * 0.35,
        filters: [filterRow("highpass", 3000), filterRow("lowpass", 7000)],
      }),
    ],
  },
];

describe("volcano sounds", () => {
  describeOneShots(SOUNDS);

  it("rumble lasts as long as the warning before an eruption (3 s)", async () => {
    const s = await playSound("rumble");
    const stops = [...oscillatorsOf(s), ...noiseSourcesOf(s)].map(
      (n) => (n.stoppedAt as number) - s.t0,
    );
    expect(Math.max(...stops)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...stops)).toBeLessThanOrEqual(3.03);
  });
});
