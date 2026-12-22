// Contracts §3.15 step 11 and §5.10: a disconnected chef lets go of its item after
// disconnectDropSeconds (3 s = 180 ticks); a leaving chef lets go at once.
import { describe, expect, it } from "vitest";
import { checkInvariants, contentsOf, getItem, heldItem, stationOf, type Item } from "../items";
import { useFixtureContent } from "../testing/content";
import { give, ingredientInit, putIn } from "../testing/items";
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

describe("disconnect drops", () => {
  it("a player holding a plate, disconnected at tick t, still holds it after t + 179 and drops it at t + 180", () => {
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
    expect(getItem(s, plate).loc).toEqual({ kind: "onFloor", tx: 1, ty: 2 }); // chef 0's spawn tile
    expect(getItem(s, plate).lastHandler).toBe(0);
    expect(checkInvariants(s)).toEqual([]);
    expect(runTicks(s, 60).filter((e) => e.e === "place")).toEqual([]); // once only
  });

  it("does not drop for a connected player, or one who came back in time", () => {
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

  it("removePlayer drops the held item immediately; the place event is in the next tick's events", () => {
    const s = newMatch();
    startPlaying(s);
    const plate = takePlate(s, 1);
    removePlayer(s, 1);
    expect(getItem(s, plate).loc).toEqual({ kind: "onFloor", tx: 8, ty: 2 }); // chef 1's spawn tile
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

  it("bread with fillings is dropped as one thing by a leaving chef, and can be picked up again", () => {
    const s = newMatch();
    startPlaying(s);
    const { bread, fillings } = giveFilledBread(s, 1);
    removePlayer(s, 1);
    expect(bread.loc).toEqual({ kind: "onFloor", tx: 8, ty: 2 });
    expect(contentsOf(s, bread)).toEqual(fillings);
    expect(tickMatch(s, TICK_DT).slice(0, 2)).toEqual([
      { e: "place", slot: 1, itemId: bread.id }, // one event, for the bread
      { e: "playerLeft", slot: 1 },
    ]);
    expect(checkInvariants(s)).toEqual([]);
    placeChef(s, 0, 7.5, 2.5, 0); // beside it, facing it
    feed(s, 0, { interact: true });
    expect(tickMatch(s, TICK_DT)).toContainEqual({ e: "pickup", slot: 0, itemId: bread.id });
    expect(contentsOf(s, bread)).toEqual(fillings);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("bread with fillings stays in the hands of a disconnected chef for 180 ticks, then lies on the floor whole", () => {
    const s = newMatch();
    startPlaying(s);
    const { bread, fillings } = giveFilledBread(s, 0);
    setPlayerConnected(s, 0, false);
    runTicks(s, 179);
    expect(heldItem(s, 0)?.id).toBe(bread.id);
    const places = tickMatch(s, TICK_DT).filter((e) => e.e === "place");
    expect(places).toEqual([{ e: "place", slot: 0, itemId: bread.id }]);
    expect(bread.loc).toEqual({ kind: "onFloor", tx: 1, ty: 2 });
    expect(contentsOf(s, bread)).toEqual(fillings);
    expect(fillings.map((f) => f.state)).toEqual(["cooked", "chopped"]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("removePlayer with empty hands queues only playerLeft", () => {
    const s = newMatch();
    startPlaying(s);
    removePlayer(s, 0);
    expect(s.pendingEvents).toEqual([{ e: "playerLeft", slot: 0 }]);
  });
});
