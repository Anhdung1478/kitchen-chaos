import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  destroyItem,
  getItem,
  heldItem,
  loseToWater,
  moveItem,
  stationItem,
  stationOf,
} from "../items";
import { removePlayer, type MatchState } from "../match";
import { useFixtureContent } from "../testing/content";
import { createDriver } from "../testing/driver";
import { ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch } from "../testing/match";
import { igniteStation } from "./heat";
import { tickReturnsAndRespawns } from "./respawn";

useFixtureContent();

// LEVEL_KITCHEN: plate stack 7 (3 clean), bowl stack 8 (2 clean), stove 12 holds pot 1, stove 16
// holds pan 2, sink 20, dirty return 21.
const PLATES = 7;
const STOVE_POT = 12;
const RETURN = 21;
const POT = 1;
const PAN = 2;
const EXT_HOME = 23; // the X counter: a flammable counter holding the extinguisher

function step(s: MatchState, tick: number): void {
  s.tick = tick;
  tickReturnsAndRespawns(s, []);
  expect(checkInvariants(s)).toEqual([]);
}

/** Takes `plates` clean plates off the stack so the sums still balance while they are pending. */
function takePlates(s: MatchState, n: number): void {
  stationOf(s, PLATES).clean -= n;
}

describe("tickReturnsAndRespawns: returns", () => {
  it("delivers a return at its tick and not before", () => {
    const s = newMatch();
    takePlates(s, 1);
    s.pendingReturns.push({ kind: "plate", atTick: 500 });
    step(s, 499);
    expect(stationOf(s, RETURN).dirtyPlates).toBe(0);
    expect(s.pendingReturns).toHaveLength(1);
    step(s, 500);
    expect(stationOf(s, RETURN).dirtyPlates).toBe(1);
    expect(s.pendingReturns).toEqual([]);
  });

  it("delivers two returns due in the same tick, a bowl too", () => {
    const s = newMatch();
    takePlates(s, 1);
    stationOf(s, 8).clean -= 1;
    s.pendingReturns.push({ kind: "plate", atTick: 500 }, { kind: "bowl", atTick: 500 });
    step(s, 500);
    expect(stationOf(s, RETURN)).toMatchObject({ dirtyPlates: 1, dirtyBowls: 1 });
    expect(s.pendingReturns).toEqual([]);
  });

  it("keeps a later return while delivering an earlier one", () => {
    const s = newMatch();
    takePlates(s, 2);
    s.pendingReturns.push({ kind: "plate", atTick: 600 }, { kind: "plate", atTick: 500 });
    step(s, 500);
    expect(stationOf(s, RETURN).dirtyPlates).toBe(1);
    expect(s.pendingReturns).toEqual([{ kind: "plate", atTick: 600 }]);
  });

  it("throws when the level has no dirty return", () => {
    const s = newMatch();
    takePlates(s, 1);
    s.pendingReturns.push({ kind: "plate", atTick: 5 });
    s.level.stations = s.level.stations.filter((st) => st.type !== "dirty-return");
    s.tick = 5;
    expect(() => tickReturnsAndRespawns(s, [])).toThrow(/dirty-return/);
  });
});

describe("tickReturnsAndRespawns: respawns", () => {
  it("a plate respawn adds one clean plate to its home stack", () => {
    const s = newMatch();
    takePlates(s, 1);
    s.pendingRespawns.push({ def: "plate", homeStationId: PLATES, atTick: 10, dirty: null });
    step(s, 9);
    expect(stationOf(s, PLATES).clean).toBe(2);
    step(s, 10);
    expect(stationOf(s, PLATES).clean).toBe(3);
    expect(s.pendingRespawns).toEqual([]);
  });

  it("a plate waits while the last plate of its stack stands there with food on it", () => {
    const s = newMatch();
    takePlates(s, 3);
    stationOf(s, 19).rackPlates = 1;
    const plate = putOn(s, PLATES, { kind: "container", def: "plate", home: PLATES });
    putIn(s, plate.id, ingredientInit("carrot", "chopped"));
    s.pendingRespawns.push({ def: "plate", homeStationId: PLATES, atTick: 10, dirty: null });
    step(s, 10);
    step(s, 200);
    expect(s.pendingRespawns).toHaveLength(1);
    moveItem(s, plate.id, { kind: "held", slot: 0 });
    step(s, 201);
    expect(stationOf(s, PLATES).clean).toBe(1);
    expect(s.pendingRespawns).toEqual([]);
  });

  it("a dirty-stack respawn adds its counts to the home dirty return", () => {
    const s = newMatch();
    takePlates(s, 2);
    stationOf(s, 8).clean -= 1;
    s.pendingRespawns.push({
      def: "dirty-stack",
      homeStationId: RETURN,
      atTick: 10,
      dirty: { plates: 2, bowls: 1 },
    });
    step(s, 10);
    expect(stationOf(s, RETURN)).toMatchObject({ dirtyPlates: 2, dirtyBowls: 1 });
    expect(s.pendingRespawns).toEqual([]);
  });

  it("a pot respawns as a new item with a new id and its home", () => {
    const s = newMatch();
    destroyItem(s, POT);
    s.pendingRespawns.push({ def: "pot", homeStationId: STOVE_POT, atTick: 10, dirty: null });
    const nextId = s.nextItemId;
    step(s, 10);
    const item = stationItem(s, STOVE_POT);
    expect(item).toMatchObject({ kind: "cookware", def: "pot", home: STOVE_POT });
    expect(item?.id).toBe(nextId);
    expect(s.pendingRespawns).toEqual([]);
  });

  it("an extinguisher respawns as kind extinguisher", () => {
    const s = newMatch();
    const ext = [...s.items.values()].find((i) => i.kind === "extinguisher");
    const home = ext?.home ?? 0;
    destroyItem(s, ext?.id ?? 0);
    s.pendingRespawns.push({ def: "extinguisher", homeStationId: home, atTick: 10, dirty: null });
    step(s, 10);
    expect(stationItem(s, home)).toMatchObject({ kind: "extinguisher", home });
  });

  it("waits while the home holds another item, then appears on the next call", () => {
    const s = newMatch();
    destroyItem(s, POT);
    // The pot's home is stove 16, which holds the pan.
    s.pendingRespawns.push({ def: "pot", homeStationId: 16, atTick: 10, dirty: null });
    step(s, 10);
    expect(s.pendingRespawns).toHaveLength(1);
    expect(stationItem(s, 16)?.id).toBe(PAN);
    destroyItem(s, PAN);
    s.pendingRespawns.push({ def: "pan", homeStationId: 12, atTick: 10, dirty: null });
    step(s, 11);
    expect(stationItem(s, 16)).toMatchObject({ def: "pot" });
    expect(stationItem(s, 12)).toMatchObject({ def: "pan" });
    expect(s.pendingRespawns).toEqual([]);
  });

  it("waits while the home station burns, then appears once the fire is out", () => {
    const s = newMatch();
    destroyItem(s, POT);
    s.pendingRespawns.push({ def: "pot", homeStationId: STOVE_POT, atTick: 10, dirty: null });
    stationOf(s, STOVE_POT).fire = { spreadTicks: 0, sprayTicks: 0 };
    step(s, 10);
    step(s, 11);
    expect(stationItem(s, STOVE_POT)).toBeNull();
    expect(s.pendingRespawns).toHaveLength(1);
    stationOf(s, STOVE_POT).fire = null;
    step(s, 12);
    expect(stationItem(s, STOVE_POT)?.def).toBe("pot");
    expect(s.pendingRespawns).toEqual([]);
  });

  it("emits no events", () => {
    const s = newMatch();
    destroyItem(s, POT);
    takePlates(s, 1);
    s.pendingReturns.push({ kind: "plate", atTick: 1 });
    s.pendingRespawns.push({ def: "pot", homeStationId: STOVE_POT, atTick: 1, dirty: null });
    s.tick = 1;
    const events: GameEvent[] = [];
    tickReturnsAndRespawns(s, events);
    expect(events).toEqual([]);
    expect(getItem(s, s.nextItemId - 1).def).toBe("pot");
  });
});

describe("tickReturnsAndRespawns: the extinguisher is never kept out by a fire", () => {
  function loseExtinguisher(s: MatchState, atTick: number): void {
    const ext = stationItem(s, EXT_HOME);
    if (ext?.kind !== "extinguisher") throw new Error("no extinguisher on counter 23");
    destroyItem(s, ext.id);
    s.pendingRespawns.push({ def: "extinguisher", homeStationId: EXT_HOME, atTick, dirty: null });
  }

  it("respawns onto its burning, empty home at the due tick; the fire goes on", () => {
    const s = newMatch();
    loseExtinguisher(s, 10);
    igniteStation(s, EXT_HOME, []);
    step(s, 9);
    expect(stationItem(s, EXT_HOME)).toBeNull();
    step(s, 10);
    expect(stationItem(s, EXT_HOME)).toMatchObject({ kind: "extinguisher", home: EXT_HOME });
    expect(stationOf(s, EXT_HOME).fire).not.toBeNull();
    expect(s.pendingRespawns).toEqual([]);
  });

  it("an occupied burning home still makes it wait, until the item is taken off", () => {
    const s = newMatch();
    loseExtinguisher(s, 10);
    const carrot = putOn(s, EXT_HOME, ingredientInit("carrot"));
    igniteStation(s, EXT_HOME, []);
    step(s, 10);
    step(s, 11);
    expect(stationItem(s, EXT_HOME)?.id).toBe(carrot.id);
    expect(s.pendingRespawns).toHaveLength(1);
    destroyItem(s, carrot.id);
    step(s, 12);
    expect(stationItem(s, EXT_HOME)?.kind).toBe("extinguisher");
    expect(s.pendingRespawns).toEqual([]);
  });

  it("in the same call a pot with a burning home keeps waiting while the extinguisher comes back", () => {
    const s = newMatch();
    destroyItem(s, POT);
    s.pendingRespawns.push({ def: "pot", homeStationId: STOVE_POT, atTick: 10, dirty: null });
    loseExtinguisher(s, 10);
    igniteStation(s, STOVE_POT, []);
    igniteStation(s, EXT_HOME, []);
    step(s, 10);
    expect(stationItem(s, EXT_HOME)?.kind).toBe("extinguisher");
    expect(stationItem(s, STOVE_POT)).toBeNull();
    expect(s.pendingRespawns).toEqual([
      { def: "pot", homeStationId: STOVE_POT, atTick: 10, dirty: null },
    ]);
  });

  it("end to end by inputs: lost to water while its home burns, back at the due tick, taken off and used on that fire", () => {
    const d = createDriver(newMatch({ seed: 3 })); // checks the invariants after every tick
    d.until((s) => s.tick === s.startsAtTick, 200);
    removePlayer(d.state, 1);
    d.walkToStation(0, EXT_HOME);
    const ext = stationItem(d.state, EXT_HOME);
    if (ext?.kind !== "extinguisher") throw new Error("no extinguisher on counter 23");
    loseToWater(d.state, ext.id); // what the gangplank or a throw does to an item over water
    const due = d.state.tick + 180; // equipmentRespawnSeconds 3
    expect(d.state.pendingRespawns).toEqual([
      { def: "extinguisher", homeStationId: EXT_HOME, atTick: due, dirty: null },
    ]);
    igniteStation(d.state, EXT_HOME, []);

    d.until((s) => stationItem(s, EXT_HOME) !== null, 400);
    expect(d.state.tick).toBe(due);
    expect(stationOf(d.state, EXT_HOME).fire).not.toBeNull();

    d.interact(0); // rule 1: an item can be taken off a burning station
    expect(heldItem(d.state, 0)?.kind).toBe("extinguisher");
    d.holdPrep(0, 89);
    expect(stationOf(d.state, EXT_HOME).fire).not.toBeNull();
    d.holdPrep(0, 1);
    expect(stationOf(d.state, EXT_HOME).fire).toBeNull();
    expect(d.events.filter((e) => e.e === "fireOut")).toEqual([
      { e: "fireOut", stationId: EXT_HOME },
    ]);
  });
});
