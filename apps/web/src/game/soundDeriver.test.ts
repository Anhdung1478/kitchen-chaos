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
