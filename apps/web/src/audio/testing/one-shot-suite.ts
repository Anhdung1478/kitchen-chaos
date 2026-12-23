/**
 * The tests every one-shot of the chapter 4 to 6 sound files gets: the sound rules (ends, frequencies,
 * summed peak, gain scaling), its clean-up, its level, its determinism and its recipe row by row.
 */
import { describe, expect, it } from "vitest";
import { SOUND_LEVELS } from "../synth/levels";
import type { OneShotName } from "../types";
import { expectRecipe, type PathRow } from "./recipe-table";
import {
  checkSummedPeak,
  expectSoundRules,
  frequencyLog,
  layersOf,
  peakOf,
  playSound,
  seededRandom,
  soundEventLog,
} from "./sound-rules";

export interface OneShotSpec {
  name: OneShotName;
  /** The table level, as a literal. */
  level: number;
  /** The recipe's length in s: the last envelope's floor. */
  seconds: number;
  /** Exact node count, the voice's out and gate included. */
  nodes: number;
  /** The recipe has random jitter. */
  jittered?: boolean;
  /** The recipe at gain 1, pitch 1 and random 0.5. */
  rows: PathRow[];
}

export function describeOneShots(specs: readonly OneShotSpec[]): void {
  describe.each(specs)("$name", ({ name, level, seconds, nodes, jittered, rows }) => {
    it("obeys every sound rule", async () => {
      await expectSoundRules(name, { nodes, maxSeconds: seconds + 0.03 });
    });

    it("peaks at its table level", async () => {
      expect(SOUND_LEVELS[name]).toBe(level);
      const peaks = layersOf(await playSound(name)).map(peakOf);
      expect(Math.max(...peaks)).toBeLessThanOrEqual(level + 1e-9);
    });

    it("keeps the summed peak at or under 1 at the random extremes", async () => {
      for (const random of [() => 0, () => 0.999999])
        checkSummedPeak(await playSound(name, { random }));
    });

    it("disconnects every node once it has ended", async () => {
      const s = await playSound(name);
      s.fake.advance(seconds + 0.1);
      expect(s.nodes.every((n) => n.disconnected)).toBe(true);
    });

    it("repeats exactly for the same seed", async () => {
      const a = soundEventLog(await playSound(name, { random: seededRandom(11) }));
      const b = soundEventLog(await playSound(name, { random: seededRandom(11) }));
      expect(a).toEqual(b);
    });

    it.runIf(jittered)("varies with the seed", async () => {
      const a = frequencyLog(await playSound(name, { random: seededRandom(11) }));
      const b = frequencyLog(await playSound(name, { random: seededRandom(12) }));
      expect(a).not.toEqual(b);
    });

    it("matches its recipe row by row", async () => {
      const s = await playSound(name);
      expectRecipe(s, s.noise, rows);
    });
  });
}
