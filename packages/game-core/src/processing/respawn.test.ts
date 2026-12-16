import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { checkInvariants, destroyItem, getItem, stationItem, stationOf } from "../items";
import type { MatchState } from "../match";
import { useFixtureContent } from "../testing/content";
import { newMatch } from "../testing/match";
import { tickReturnsAndRespawns } from "./respawn";

useFixtureContent();

// LEVEL_KITCHEN: plate stack 7 (3 clean), bowl stack 8 (2 clean), stove 12 holds pot 1, stove 16
// holds pan 2, sink 20, dirty return 21.
const PLATES = 7;
const STOVE_POT = 12;
const RETURN = 21;
const POT = 1;
const PAN = 2;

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
