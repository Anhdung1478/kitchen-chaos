// Contracts §3.15 step 11 and §5.10: what a disconnected chef holds goes to the nearest free counter
// after disconnectDropSeconds (3 s = 180 ticks); what a leaving chef holds goes there at once.
import { describe, expect, it } from "vitest";
import { checkInvariants, contentsOf, getItem, heldItem, stationOf, type Item } from "../items";
import { useFixtureContent } from "../testing/content";
import { give, ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import { removePlayer, setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
import type { MatchState, Slot } from "./types";
import { TICK_DT } from "../physics";

useFixtureContent();

function takePlate(s: MatchState, slot: Slot): number {
  stationOf(s, 7).clean -= 1;
  return give(s, slot, { kind: "container", def: "plate", home: 7 }).id;
}

describe("what an absent chef holds", () => {
  it("a player holding a plate, disconnected at tick t, still holds it after t + 179; at t + 180 it is on the nearest counter", () => {
    const s = newMatch();
    startPlaying(s);
    runTicks(s, 5);
    const plate = takePlate(s, 0);
    setPlayerConnected(s, 0, false);
    const t = s.tick;
    const early = runTicks(s, 179);
    expect(s.tick).toBe(t + 179);
    expect(heldItem(s, 0)?.id).toBe(plate);
    expect(early.filter((e) => e.e === "place")).toEqual([]);
    const events = tickMatch(s, TICK_DT);
    expect(events).toContainEqual({ e: "place", slot: 0, itemId: plate });
    expect(heldItem(s, 0)).toBeNull();
    expect(getItem(s, plate).loc).toEqual({ kind: "onStation", stationId: 10 }); // from chef 0's spawn (1,2)
    expect(getItem(s, plate).lastHandler).toBe(0);
    expect(checkInvariants(s)).toEqual([]);
    expect(runTicks(s, 60).filter((e) => e.e === "place")).toEqual([]); // once only
  });

  it("takes nothing from a connected player, or one who came back in time", () => {
    const s = newMatch();
    startPlaying(s);
    const a = takePlate(s, 0);
    const b = takePlate(s, 1);
    setPlayerConnected(s, 1, false);
    runTicks(s, 100);
    setPlayerConnected(s, 1, true);
    runTicks(s, 300);
    expect(heldItem(s, 0)?.id).toBe(a);
    expect(heldItem(s, 1)?.id).toBe(b);
  });

  it("removePlayer puts the held item there immediately; the place event is in the next tick's events", () => {
    const s = newMatch();
    startPlaying(s);
    const plate = takePlate(s, 1);
    removePlayer(s, 1);
    expect(getItem(s, plate).loc).toEqual({ kind: "onStation", stationId: 11 }); // from chef 1's spawn (8,2)
    expect(heldItem(s, 1)).toBeNull();
    expect(checkInvariants(s)).toEqual([]);
    const events = tickMatch(s, TICK_DT);
    expect(events.slice(0, 2)).toEqual([
      { e: "place", slot: 1, itemId: plate },
      { e: "playerLeft", slot: 1 },
    ]);
  });

  /** Grilled bread with pork and cucumber, held by `slot`. */
  function giveFilledBread(s: MatchState, slot: Slot): { bread: Item; fillings: Item[] } {
    const bread = give(s, slot, ingredientInit("bread", "cooked"));
    const fillings = [
      putIn(s, bread.id, ingredientInit("pork", "cooked")),
      putIn(s, bread.id, ingredientInit("cucumber", "chopped")),
    ];
    return { bread, fillings };
  }

  it("bread with fillings goes there as one thing for a leaving chef, and can be picked up again", () => {
    const s = newMatch();
    startPlaying(s);
    const { bread, fillings } = giveFilledBread(s, 1);
    removePlayer(s, 1);
    expect(bread.loc).toEqual({ kind: "onStation", stationId: 11 });
    expect(contentsOf(s, bread)).toEqual(fillings);
    expect(tickMatch(s, TICK_DT).slice(0, 2)).toEqual([
      { e: "place", slot: 1, itemId: bread.id }, // one event, for the bread
      { e: "playerLeft", slot: 1 },
    ]);
    expect(checkInvariants(s)).toEqual([]);
    placeChef(s, 0, 5.5, 2.5, 64); // beside it, facing it
    feed(s, 0, { interact: true });
    expect(tickMatch(s, TICK_DT)).toContainEqual({ e: "pickup", slot: 0, itemId: bread.id });
    expect(contentsOf(s, bread)).toEqual(fillings);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("bread with fillings stays in the hands of a disconnected chef for 180 ticks, then lies on a counter whole", () => {
    const s = newMatch();
    startPlaying(s);
    const { bread, fillings } = giveFilledBread(s, 0);
    setPlayerConnected(s, 0, false);
    runTicks(s, 179);
    expect(heldItem(s, 0)?.id).toBe(bread.id);
    const places = tickMatch(s, TICK_DT).filter((e) => e.e === "place");
    expect(places).toEqual([{ e: "place", slot: 0, itemId: bread.id }]);
    expect(bread.loc).toEqual({ kind: "onStation", stationId: 10 });
    expect(contentsOf(s, bread)).toEqual(fillings);
    expect(fillings.map((f) => f.state)).toEqual(["cooked", "chopped"]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("with no free counter an ingredient is lost, and a plate goes back to its stack", () => {
    const s = newMatch();
    startPlaying(s);
    for (const id of [10, 11, 14, 15, 19]) putOn(s, id, ingredientInit("egg"));
    const clean = stationOf(s, 7).clean;
    const plate = takePlate(s, 0);
    const pork = give(s, 1, ingredientInit("pork"));
    removePlayer(s, 1);
    expect(s.items.has(pork.id)).toBe(false);
    setPlayerConnected(s, 0, false);
    runTicks(s, 180);
    expect(s.items.has(plate)).toBe(false);
    expect(checkInvariants(s)).toEqual([]);
    runTicks(s, 180);
    expect(stationOf(s, 7).clean).toBe(clean);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("removePlayer with empty hands queues only playerLeft", () => {
    const s = newMatch();
    startPlaying(s);
    removePlayer(s, 0);
    expect(s.pendingEvents).toEqual([{ e: "playerLeft", slot: 0 }]);
  });
});
