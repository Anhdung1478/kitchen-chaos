// One stage for each mechanic of chapters 4 to 6 (milestone-12.md): walkers and cars, turning planks,
// eruptions. The hashes were recorded when the chapters were opened, so that a change meant to leave
// their simulation alone is seen if it does not. They change only when one of these stages, a tuning
// value or a rule is changed on purpose: then record them again from the run that fails here.
import { getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { buildSnapshot, commitSnapshot } from "../snapshot";
import { stateHash } from "../testing/digest";
import { newMatch } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import type { Slot } from "./types";

const TICKS = 2000;
const SLOTS: Slot[] = [0, 1, 2, 3];

/** Four chefs with seeded random inputs; one number for all states, one for all events and snapshots. */
function run(levelId: string): { states: number; sent: number; last: number } {
  const s = newMatch({ level: getLevel(levelId), slots: SLOTS, seed: 12 });
  const rng = createRng(4242);
  startPlaying(s);
  let states = 0;
  let sent = 0;
  const mix = (h: number, n: number): number => (Math.imul(h, 31) + n) >>> 0;
  const text = (h: number, t: string): number => {
    for (let i = 0; i < t.length; i++) h = mix(h, t.charCodeAt(i));
    return h;
  };
  for (let i = 0; i < TICKS; i++) {
    for (const slot of SLOTS) {
      feed(s, slot, {
        mx: rng.int(3) - 1,
        my: rng.int(3) - 1,
        prep: rng.next() < 0.3,
        ...(rng.next() < 0.05 ? { dash: true as const } : {}),
        ...(rng.next() < 0.1 ? { interact: true as const } : {}),
        ...(rng.next() < 0.03 ? { throw: true as const } : {}),
      });
    }
    sent = text(sent, JSON.stringify(runTicks(s, 1)));
    states = mix(states, stateHash(s));
    sent = text(sent, JSON.stringify(buildSnapshot(s, 0, i % 60 === 0)));
    if (i % 3 === 0) commitSnapshot(s);
  }
  return { states, sent, last: stateHash(s) };
}

describe("a match on a stage with a mechanic of chapters 4 to 6", () => {
  it.each([
    ["rush-hour", { states: 3713319071, sent: 2624683525, last: 58250905 }],
    ["three-baskets", { states: 2488886826, sent: 1372577643, last: 3312604755 }],
    ["crater-kitchen", { states: 4068918510, sent: 2271233031, last: 3376219653 }],
  ])("%s: the same states, events and snapshots as recorded", (id, expected) => {
    expect(run(id)).toEqual(expected);
  });
});
