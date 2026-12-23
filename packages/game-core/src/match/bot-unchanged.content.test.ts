// The scripted chef of testing/bot.ts learnt to mind people, cars, planks and embers in Milestone 12. On an
// old stage it must still press the same keys: the hashes below cover every event, its tick and the last
// state of a whole match. They change only when an old stage, a tuning value, a rule or the bot is changed
// on purpose: then record them again from the run that fails here.
import { getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { stateDigest } from "../testing/digest";
import { drive, playToTheEnd, soloMatch } from "../testing/solo";

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) >>> 0;
  return h;
}

describe("the scripted chef on an old stage", () => {
  it.each([
    ["starter-kitchen", { events: 2116051879, last: 3784778695 }],
    ["floating-restaurant", { events: 718008090, last: 4092740824 }],
  ])(
    "%s, seed 1: the same match as before Milestone 12",
    (id, expected) => {
      const state = soloMatch(getLevel(id), 1);
      const solo = drive(state, true);
      playToTheEnd(solo);
      const { events, eventTicks } = solo.d;
      expect({
        events: hash(JSON.stringify([events, eventTicks])),
        last: hash(stateDigest(state)),
      }).toEqual(expected);
    },
    60_000,
  );
});
