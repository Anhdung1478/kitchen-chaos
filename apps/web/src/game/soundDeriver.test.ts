import { describe, expect, it } from "vitest";
import { PLAYER_FLAG } from "../net/protocol";
import { SoundDeriver, type DerivedSoundInput, type DerivedSounds } from "./soundDeriver";

const { moving, dashing, chopping, spraying } = PLAYER_FLAG;

function input(over: Partial<DerivedSoundInput>): DerivedSoundInput {
  return {
    nowMs: 0,
    mySlot: 0,
    chefs: [],
    localDashSent: false,
    timeLeft: 120,
    playing: true,
    ...over,
  };
}

/** Runs the deriver every 10 ms from `from` to `to` inclusive with the given input. */
function run(
  d: SoundDeriver,
  from: number,
  to: number,
  over: Omit<Partial<DerivedSoundInput>, "nowMs">,
): DerivedSounds[] {
  const out: DerivedSounds[] = [];
  for (let t = from; t <= to; t += 10) out.push(d.update(input({ ...over, nowMs: t })));
  return out;
}

function oneShots(results: DerivedSounds[], name: string) {
  return results.flatMap((r) => r.oneShots.filter((s) => s.name === name));
}

describe("SoundDeriver", () => {
  it("plays footsteps every 0.28 s while a chef moves: gain 1 for my slot, 0.4 for another", () => {
    const d = new SoundDeriver();
    const results = run(d, 0, 1000, {
      chefs: [
        { slot: 0, flags: moving },
        { slot: 1, flags: moving },
      ],
    });
    const steps = oneShots(results, "footstep");
    expect(steps.filter((s) => s.options?.gain === 1)).toHaveLength(4);
    expect(steps.filter((s) => s.options?.gain === 0.4)).toHaveLength(4);
    // At 0, 0.28, 0.56 and 0.84 s.
    const times = results.flatMap((r, i) =>
      r.oneShots.some((s) => s.name === "footstep" && s.options?.gain === 1) ? [i * 10] : [],
    );
    expect(times).toEqual([0, 280, 560, 840]);
  });

  it("stops footsteps when the chef stops and starts again at once", () => {
    const d = new SoundDeriver();
    run(d, 0, 100, { chefs: [{ slot: 0, flags: moving }] });
    expect(oneShots(run(d, 110, 500, { chefs: [{ slot: 0, flags: 0 }] }), "footstep")).toEqual([]);
    const again = run(d, 510, 510, { chefs: [{ slot: 0, flags: moving }] });
    expect(oneShots(again, "footstep")).toHaveLength(1);
  });

  it("is silent for a chef who is knocked out: no steps, no work, no dash of mine", () => {
    const d = new SoundDeriver();
    const flags = PLAYER_FLAG.out | moving | chopping | dashing;
    const results = run(d, 0, 700, {
      localDashSent: true,
      chefs: [
        { slot: 0, flags },
        { slot: 1, flags },
      ],
    });
    expect(results.flatMap((r) => r.oneShots)).toEqual([]);
    // What it sprayed with stops as it is hit.
    d.update(input({ nowMs: 710, chefs: [{ slot: 1, flags: spraying }] }));
    const hit = d.update(
      input({ nowMs: 720, chefs: [{ slot: 1, flags: spraying | PLAYER_FLAG.out }] }),
    );
    expect(hit.loopsOff).toEqual(["spray:1"]);
  });

  it("plays dash once when my dash was sent, and once on another chef's dashing rising edge", () => {
    const d = new SoundDeriver();
    const mine = d.update(input({ nowMs: 0, localDashSent: true, chefs: [{ slot: 0, flags: 0 }] }));
    expect(oneShots([mine], "dash")).toHaveLength(1);

    const results = run(d, 10, 300, {
      chefs: [
        { slot: 0, flags: dashing },
        { slot: 1, flags: dashing },
      ],
    });
    // My own dashing flag plays nothing (the sent dash already did); slot 1 plays once.
    expect(oneShots(results, "dash")).toHaveLength(1);
    expect(oneShots(results, "dash")[0]?.options?.gain).toBe(0.4);
  });

  it("plays chop every 0.33 s while a chef chops", () => {
    const d = new SoundDeriver();
    const chops = oneShots(run(d, 0, 1000, { chefs: [{ slot: 0, flags: chopping }] }), "chop");
    expect(chops).toHaveLength(4); // 0, 0.33, 0.66, 0.99 s
  });

  it("turns the spray loop on and off with the spraying flag", () => {
    const d = new SoundDeriver();
    const on = d.update(input({ nowMs: 0, chefs: [{ slot: 1, flags: spraying }] }));
    expect(on.loopsOn).toEqual([{ key: "spray:1", name: "extinguisher" }]);
    const still = d.update(input({ nowMs: 10, chefs: [{ slot: 1, flags: spraying }] }));
    expect(still.loopsOn).toEqual([]);
    const off = d.update(input({ nowMs: 20, chefs: [{ slot: 1, flags: 0 }] }));
    expect(off.loopsOff).toEqual(["spray:1"]);
  });

  it("turns the spray loop off when the chef disappears", () => {
    const d = new SoundDeriver();
    d.update(input({ nowMs: 0, chefs: [{ slot: 2, flags: spraying }] }));
    expect(d.update(input({ nowMs: 10, chefs: [] })).loopsOff).toEqual(["spray:2"]);
  });

  it("gives finalTempo once when time left crosses 30 s while playing", () => {
    const d = new SoundDeriver();
    expect(d.update(input({ nowMs: 0, timeLeft: 31 })).finalTempo).toBe(false);
    expect(d.update(input({ nowMs: 10, timeLeft: 30 })).finalTempo).toBe(true);
    expect(d.update(input({ nowMs: 20, timeLeft: 29.9 })).finalTempo).toBe(false);
    expect(d.update(input({ nowMs: 30, timeLeft: 10 })).finalTempo).toBe(false);
  });

  it("gives no finalTempo while not playing", () => {
    const d = new SoundDeriver();
    expect(d.update(input({ timeLeft: 20, playing: false })).finalTempo).toBe(false);
    expect(d.update(input({ nowMs: 10, timeLeft: 20, playing: true })).finalTempo).toBe(true);
  });

  describe("the hurry cue", () => {
    /** The cues given over these frames: each entry is [timeLeft, playing]. */
    function cues(d: SoundDeriver, frames: readonly (readonly [number, boolean?])[]) {
      const results = frames.map(([timeLeft, playing = true], i) =>
        d.update(input({ nowMs: i * 10, timeLeft, playing })),
      );
      return oneShots(results, "hurry");
    }

    it("plays once when a running match crosses from more than 30 s to 30 s", () => {
      const got = cues(new SoundDeriver(), [[31], [30.05], [30], [29.9], [10], [0]]);
      expect(got).toEqual([{ name: "hurry" }]);
    });

    it("plays when a snapshot jumps from 40 s to 20 s", () => {
      expect(cues(new SoundDeriver(), [[40], [20], [19]])).toHaveLength(1);
    });

    it.each([30, 25, 0.5])("is silent for somebody who joins with %s s left", (timeLeft) => {
      const d = new SoundDeriver();
      expect(cues(d, [[timeLeft], [timeLeft - 0.1]])).toEqual([]);
    });

    it("is silent in a match that never has more than 30 s, though the tempo is final", () => {
      const d = new SoundDeriver();
      const countdown = d.update(input({ timeLeft: 25, playing: false }));
      const first = d.update(input({ nowMs: 10, timeLeft: 25 }));
      expect([...countdown.oneShots, ...first.oneShots]).toEqual([]);
      expect(first.finalTempo).toBe(true);
    });

    it("does not count the time seen before the match is running", () => {
      expect(cues(new SoundDeriver(), [[60, false], [20]])).toEqual([]);
    });

    it("does not play again when the time goes back above 30 s and down again", () => {
      expect(cues(new SoundDeriver(), [[31], [29], [31], [28]])).toHaveLength(1);
    });

    it("is silent after reset until the time has been above 30 s again", () => {
      const d = new SoundDeriver();
      cues(d, [[31]]);
      d.reset();
      expect(cues(d, [[20]])).toEqual([]);
    });
  });

  it("reset forgets every chef and the tempo", () => {
    const d = new SoundDeriver();
    d.update(input({ nowMs: 0, timeLeft: 20, chefs: [{ slot: 1, flags: spraying | moving }] }));
    d.reset();
    const after = d.update(
      input({ nowMs: 10, timeLeft: 20, chefs: [{ slot: 1, flags: spraying }] }),
    );
    expect(after.loopsOn).toEqual([{ key: "spray:1", name: "extinguisher" }]);
    expect(after.loopsOff).toEqual([]);
    expect(after.finalTempo).toBe(true);
  });

  it("gives no finalTempo after markFinalTempoDone", () => {
    const d = new SoundDeriver();
    d.markFinalTempoDone();
    expect(d.update(input({ nowMs: 0, timeLeft: 20 })).finalTempo).toBe(false);
  });
});
