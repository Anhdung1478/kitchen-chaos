import { describe, it } from "vitest";
import { SOUND_LEVELS } from "../synth/levels";
import type { OneShotName } from "../types";
import { checkNoiseFitsBuffer, playSound } from "./sound-rules";

/** Every one-shot of the game. Loops and their events pass the same rule through `checkGraphRules`. */
describe.each(Object.keys(SOUND_LEVELS) as OneShotName[])("%s", (name) => {
  it("never runs out of noise buffer", async () => {
    for (const random of [() => 0.5, () => 0.999999])
      checkNoiseFitsBuffer(await playSound(name, { random }));
  });
});
