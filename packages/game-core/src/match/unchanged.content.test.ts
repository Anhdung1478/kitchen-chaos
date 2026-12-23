// Milestone 12 added tiles, mechanics, a player field and two steps to the tick. A match of an old
// stage must still run as it did before: the hashes below were recorded on the tree without them.
// They change only when an old stage, a tuning value or a rule is changed on purpose: then record
// them again from the run that fails here.
import { getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { buildSnapshot, commitSnapshot } from "../snapshot";
import { stateDigest, stateHash } from "../testing/digest";
import { newMatch } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import type { MatchState, Slot } from "./types";

const TICKS = 2000;
const SLOTS: Slot[] = [0, 1, 2, 3];

/** The state without the two fields Milestone 12 added, after checking that an old stage leaves them empty. */
function asBefore(s: MatchState): MatchState {
  expect(s.level.planks).toEqual([]);
  expect(s.players.map((p) => p.outUntilTick)).toEqual([null, null, null, null]);
  // The digest leaves out a field that is undefined.
  const level = { ...s.level, planks: undefined };
  const players = s.players.map((p) => ({ ...p, outUntilTick: undefined }));
  return { ...s, level, players } as unknown as MatchState;
}

/** Four chefs with seeded random inputs; one number for all states, one for all snapshots. */
function run(levelId: string): { states: number; snapshots: number; last: number } {
  const s = newMatch({ level: getLevel(levelId), slots: SLOTS, seed: 12 });
  const rng = createRng(4242);
  startPlaying(s);
  let states = 0;
  let snapshots = 0;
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
    snapshots = text(snapshots, JSON.stringify(runTicks(s, 1)));
    states = mix(states, stateHash(asBefore(s)));
    snapshots = text(snapshots, JSON.stringify(buildSnapshot(s, 0, i % 60 === 0)));
    if (i % 3 === 0) commitSnapshot(s);
  }
  return { states, snapshots, last: text(0, stateDigest(asBefore(s))) };
}

describe("a match of an old stage", () => {
  it.each([
    ["starter-kitchen", { states: 134347609, snapshots: 1210008574, last: 1569840214 }],
    ["floating-restaurant", { states: 1206551925, snapshots: 2557112331, last: 1949735158 }],
  ])("%s: the same states, events and snapshots as before Milestone 12", (id, expected) => {
    expect(run(id)).toEqual(expected);
  });
});
