import { describe, expect, it } from "vitest";
import { createAudioEngine, oneShotRegistry } from "../engine";
import { createFakeContext } from "../testing/fake-audio-context";
import type { OneShotName, SynthParams } from "../types";
import { SOUND_LEVELS } from "./levels";

/** Every one-shot's level, the "Level" column of the plan's "Sound design" table (the last nine: Milestone 12), as literals. */
const TABLE: Record<OneShotName, number> = {
  footstep: 0.3,
  dash: 0.45,
  chop: 0.55,
  chopDone: 0.5,
  cookDone: 0.6,
  washDone: 0.4,
  pickup: 0.4,
  place: 0.35,
  throw: 0.35,
  catch: 0.4,
  trash: 0.4,
  orderNew: 0.3,
  serve: 1,
  success: 0.7,
  expired: 0.55,
  reject: 0.4,
  burnWarning: 0.55,
  burnt: 0.45,
  fireStart: 0.55,
  fireOut: 0.4,
  countdownTick: 0.55,
  countdownGo: 0.8,
  fanfare1: 0.75,
  fanfare2: 0.8,
  fanfare3: 0.85,
  uiClick: 0.3,
  uiHover: 0.1,
  playerLeft: 0.3,
  playerBack: 0.3,
  carHorn: 0.35,
  carPass: 0.35,
  knockout: 0.55,
  chefBack: 0.4,
  walkerStep: 0.12,
  plankCreak: 0.3,
  plankLock: 0.4,
  rumble: 0.7,
  emberLand: 0.45,
  hurry: 0.8,
};

describe("SOUND_LEVELS", () => {
  it("pins all 39 levels", () => {
    expect(Object.keys(TABLE)).toHaveLength(39);
    expect(SOUND_LEVELS).toEqual(TABLE);
  });

  it("is applied by the engine exactly once: a synth receives option gain x level", async () => {
    const harness = createFakeContext();
    let clock = 0;
    const engine = createAudioEngine({
      createContext: harness.createContext,
      now: () => clock,
      random: () => 0.5,
    });
    await engine.unlock();
    const original = { ...oneShotRegistry };
    try {
      for (const name of Object.keys(TABLE) as OneShotName[]) {
        const seen: number[] = [];
        oneShotRegistry[name] = (_v, p: SynthParams) => {
          seen.push(p.gain);
        };
        clock += 1000;
        expect(engine.play(name)).toBe(true);
        clock += 1000;
        expect(engine.play(name, { gain: 0.5 })).toBe(true);
        expect(seen).toHaveLength(2);
        expect(seen[0]).toBeCloseTo(TABLE[name], 12);
        expect(seen[1]).toBeCloseTo(TABLE[name] * 0.5, 12);
      }
    } finally {
      Object.assign(oneShotRegistry, original);
    }
  });
});
