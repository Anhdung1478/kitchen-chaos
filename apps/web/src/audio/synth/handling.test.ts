import { describe, expect, it } from "vitest";
import type { OneShotName } from "../types";
import { FakeBiquadFilterNode } from "../testing/fake-audio-context";
import {
  expectSoundRules,
  filtersOf,
  layersOf,
  noiseSourcesOf,
  oscillatorsOf,
  peakOf,
  playSound,
  seededRandom,
  soundEventLog,
  sourcesOf,
} from "../testing/sound-rules";

/** name, stated length in s, exact node count (the voice's out and gate included) */
const SOUNDS: Array<[OneShotName, number, number]> = [
  ["footstep", 0.09, 7],
  ["dash", 0.34, 7],
  ["chop", 0.12, 11],
  ["pickup", 0.08, 7],
  ["place", 0.075, 7],
  ["throw", 0.14, 10],
  ["catch", 0.12, 12],
  ["trash", 0.21, 12],
];

/** Sounds whose recipe has random jitter. */
const JITTERED = SOUNDS.filter(([n]) => n !== "dash");

describe.each(SOUNDS)("%s", (name, maxSeconds, nodeCount) => {
  it("obeys every sound rule", async () => {
    await expectSoundRules(name, { maxNodes: nodeCount, maxSeconds: maxSeconds + 0.03 });
  });

  it("creates exactly the pinned number of nodes", async () => {
    expect((await playSound(name)).nodes).toHaveLength(nodeCount);
  });

  it("starts noise sources at a random offset in [0, 1.5]", async () => {
    for (const s of noiseSourcesOf(await playSound(name, { random: seededRandom(5) }))) {
      expect(s.offset).toBeGreaterThanOrEqual(0);
      expect(s.offset).toBeLessThanOrEqual(1.5);
    }
  });

  it("repeats exactly for the same seed (full event log)", async () => {
    const a = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    const b = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    expect(a).toEqual(b);
  });
});

describe.each(JITTERED)("%s variation", (name) => {
  it("differs for a different seed", async () => {
    const a = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    const b = soundEventLog(await playSound(name, { random: seededRandom(12) }));
    expect(a).not.toEqual(b);
  });
});

describe("timing offsets are in seconds", () => {
  it("catch: the pop starts 0.04 s after the tap", async () => {
    const s = await playSound("catch");
    const starts = sourcesOf(s).map((x) => x.startedAt as number);
    expect(starts.filter((t) => Math.abs(t - s.t0) < 1e-9)).toHaveLength(2);
    expect(starts.filter((t) => Math.abs(t - (s.t0 + 0.04)) < 1e-9)).toHaveLength(2);
  });

  it("trash: the tap starts 0.12 s in", async () => {
    const s = await playSound("trash");
    const starts = sourcesOf(s).map((x) => x.startedAt as number);
    expect(starts.filter((t) => Math.abs(t - (s.t0 + 0.12)) < 1e-9)).toHaveLength(2);
  });
});

describe("variation and options", () => {
  const firstFreq = async (name: OneShotName, calls: number, pitch = 1) =>
    oscillatorsOf(await playSound(name, { random: () => 0.5, calls, options: { pitch } }))[0]
      ?.frequency.value as number;

  it("footstep alternates the foot: odd calls are about 7% lower", async () => {
    expect((await firstFreq("footstep", 2)) / (await firstFreq("footstep", 1))).toBeCloseTo(
      0.93,
      6,
    );
    expect((await firstFreq("footstep", 3)) / (await firstFreq("footstep", 1))).toBeCloseTo(1, 6);
  });

  it("chop raises pitch by 1.12 on every 3rd call", async () => {
    expect((await firstFreq("chop", 3)) / (await firstFreq("chop", 1))).toBeCloseTo(1.12, 6);
    expect((await firstFreq("chop", 2)) / (await firstFreq("chop", 1))).toBeCloseTo(1, 6);
    expect((await firstFreq("chop", 6)) / (await firstFreq("chop", 1))).toBeCloseTo(1.12, 6);
  });

  it("pitch 2 doubles the first oscillator of pickup", async () => {
    expect((await firstFreq("pickup", 1, 2)) / (await firstFreq("pickup", 1, 1))).toBeCloseTo(2, 6);
  });

  it("pitch 2 doubles the noise filters of place and chop (inside the clamp)", async () => {
    for (const name of ["place", "chop"] as const) {
      const at = async (pitch: number) =>
        filtersOf(await playSound(name, { options: { pitch } }))
          .map((f) => f.frequency.value)
          .filter((f) => f !== 8000);
      const one = await at(1);
      const two = await at(2);
      expect(one.length).toBeGreaterThan(0);
      two.forEach((f, i) => expect(f).toBeCloseTo((one[i] as number) * 2, 6));
    }
  });

  it("low-passes the triangle layers of pop and chop at 8 kHz", async () => {
    for (const name of ["pickup", "chop"] as const) {
      const s = await playSound(name);
      const triangles = oscillatorsOf(s).filter((o) => o.type === "triangle");
      expect(triangles.length).toBeGreaterThan(0);
      for (const tri of triangles) {
        const lp = tri.connections[0];
        expect(lp).toBeInstanceOf(FakeBiquadFilterNode);
        const filter = lp as FakeBiquadFilterNode;
        expect(filter.type).toBe("lowpass");
        expect(filter.frequency.value).toBe(8000);
      }
    }
  });

  it("chop sums to 0.9625 at out", async () => {
    const s = await playSound("chop");
    const sum = layersOf(s).reduce((a, l) => a + peakOf(l), 0);
    expect(sum).toBeCloseTo(0.9625, 9);
  });
});
