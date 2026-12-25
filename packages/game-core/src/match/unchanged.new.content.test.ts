// One stage for each mechanic of chapters 4 to 6 (milestone-12.md): walkers and cars, turning planks,
// eruptions. The hashes were recorded when the chapters were opened, so that a change meant to leave
// their simulation alone is seen if it does not.
//
// The level definition is inside the hash (it is part of the match state): a balance retune of one of
// these stages alone, with no change to any rule, fails this test. So does a change of a tuning value
// or a rule. When the change is meant, record the hashes again: run this file and copy the received
// states, sent and last from the failure into the table below. The counts beside them must stay above
// zero, so that the new hashes still pin a run in which the mechanic acts; if one is zero, change the
// input seed or the number of ticks.
import { getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import type { EruptionRuntime } from "../environment/types";
import { createRng } from "../rng";
import { buildSnapshot, commitSnapshot } from "../snapshot";
import { stateHash } from "../testing/digest";
import { newMatch } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import type { Slot } from "./types";

const TICKS = 2000;
const SLOTS: Slot[] = [0, 1, 2, 3];

/**
 * Four chefs with seeded random inputs; one number for all states, one for all events and snapshots,
 * and how often the things of the mechanics happened.
 */
function run(levelId: string) {
  const s = newMatch({ level: getLevel(levelId), slots: SLOTS, seed: 12 });
  const rng = createRng(4242);
  startPlaying(s);
  let states = 0;
  let sent = 0;
  const seen = {
    knockedOut: 0,
    chefBack: 0,
    playerTicksOnPlank: 0,
    rumble: 0,
    emberLanded: 0,
    floorFireStarted: 0,
  };
  const fires = new Set<string>();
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
    const events = runTicks(s, 1);
    for (const { e } of events) {
      if (e === "knockedOut" || e === "chefBack" || e === "rumble" || e === "emberLanded") {
        seen[e] += 1;
      }
    }
    for (const { body } of s.players) {
      const tile = Math.floor(body.y) * s.level.width + Math.floor(body.x);
      if (s.level.tiles[tile] === "plank") seen.playerTicksOnPlank += 1;
    }
    for (const env of s.env) {
      if (env.id !== "eruption") continue;
      for (const f of (env as EruptionRuntime).fires) fires.add(`${f.x},${f.y},${f.sinceTick}`);
    }
    sent = text(sent, JSON.stringify(events));
    states = mix(states, stateHash(s));
    sent = text(sent, JSON.stringify(buildSnapshot(s, 0, i % 60 === 0)));
    if (i % 3 === 0) commitSnapshot(s);
  }
  seen.floorFireStarted = fires.size;
  return { hashes: { states, sent, last: stateHash(s) }, seen };
}

describe("a match on a stage with a mechanic of chapters 4 to 6", () => {
  it.each([
    [
      "rush-hour",
      ["knockedOut", "chefBack"],
      { states: 3645858466, sent: 4041626138, last: 1355738965 },
    ],
    [
      "three-baskets",
      ["playerTicksOnPlank"],
      { states: 3039121051, sent: 3771516134, last: 889128876 },
    ],
    [
      "crater-kitchen",
      ["rumble", "emberLanded", "floorFireStarted"],
      { states: 1819745477, sent: 2756397772, last: 2897324339 },
    ],
  ] as const)("%s: the mechanic acts, and all is as recorded", (id, acts, expected) => {
    const { hashes, seen } = run(id);
    for (const what of acts) expect(seen[what], what).toBeGreaterThan(0);
    expect(hashes).toEqual(expected);
  });
});
