import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { checkInvariants, getItem, stationItem, stationOf } from "../items";
import { LEVEL_KITCHEN, withLevel } from "../testing/fixtures";
import { useFixtureContent } from "../testing/content";
import { ingredientInit, putOn } from "../testing/items";
import { newMatch } from "../testing/match";
import { workChop, workSpray, workWash } from "./work";

useFixtureContent();

const BOARD = 9;
const COUNTER = 10;
const STOVE_PAN = 16;
const SINK = 20;
const RACK = 19;

function repeat(n: number, fn: () => boolean): boolean[] {
  return Array.from({ length: n }, fn);
}

function burn(s: ReturnType<typeof newMatch>, id: number): void {
  stationOf(s, id).fire = { spreadTicks: 0, sprayTicks: 0 };
}

describe("workChop", () => {
  it("chops a raw carrot on the 90th call, with one chopDone and one stat", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    const ev: GameEvent[] = [];
    expect(repeat(89, () => workChop(s, 0, BOARD, ev)).every(Boolean)).toBe(true);
    expect(carrot.state).toBe("raw");
    expect(carrot.progressTicks).toBe(89);
    expect(carrot.progressVia).toBe("chop");
    expect(ev).toEqual([]);
    expect(workChop(s, 0, BOARD, ev)).toBe(true);
    expect(carrot.state).toBe("chopped");
    expect(carrot.progressTicks).toBe(0);
    expect(carrot.progressVia).toBeNull();
    expect(ev).toEqual([{ e: "chopDone", itemId: carrot.id }]);
    expect(s.players[0]?.stats.itemsChopped).toBe(1);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("keeps progress over a pause", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"));
    const ev: GameEvent[] = [];
    repeat(45, () => workChop(s, 0, BOARD, ev));
    expect(carrot.progressTicks).toBe(45);
    repeat(45, () => workChop(s, 0, BOARD, ev));
    expect(carrot.state).toBe("chopped");
    expect(ev).toHaveLength(1);
  });

  it("restarts when progress came from another via", () => {
    const s = newMatch();
    const carrot = putOn(s, BOARD, ingredientInit("carrot"), {
      progressVia: "grill",
      progressTicks: 50,
    });
    workChop(s, 0, BOARD, []);
    expect(carrot.progressVia).toBe("chop");
    expect(carrot.progressTicks).toBe(1);
  });

  it("returns false when there is nothing to chop", () => {
    const ev: GameEvent[] = [];
    const rice = newMatch();
    putOn(rice, BOARD, ingredientInit("rice"));
    expect(workChop(rice, 0, BOARD, ev)).toBe(false);
    const done = newMatch();
    putOn(done, BOARD, ingredientInit("carrot", "chopped"));
    expect(workChop(done, 0, BOARD, ev)).toBe(false);
    const burning = newMatch();
    const c = putOn(burning, BOARD, ingredientInit("carrot"));
    burn(burning, BOARD);
    expect(workChop(burning, 0, BOARD, ev)).toBe(false);
    expect(c.progressTicks).toBe(0);
    expect(workChop(newMatch(), 0, BOARD, ev)).toBe(false);
    const counter = newMatch();
    putOn(counter, COUNTER, ingredientInit("carrot"));
    expect(workChop(counter, 0, COUNTER, ev)).toBe(false);
    expect(ev).toEqual([]);
  });
});

describe("stats go to the working slot", () => {
  it("counts a chop for slot 1 only", () => {
    const s = newMatch();
    putOn(s, BOARD, ingredientInit("carrot"));
    repeat(90, () => workChop(s, 1, BOARD, []));
    expect(s.players[1]?.stats.itemsChopped).toBe(1);
    expect(s.players[0]?.stats.itemsChopped).toBe(0);
  });

  it("counts a wash for slot 1 only", () => {
    const s = newMatch();
    stationOf(s, SINK).dirtyPlates = 1;
    stationOf(s, 7).clean -= 1;
    repeat(150, () => workWash(s, 1, SINK, []));
    expect(s.players[1]?.stats.dishesWashed).toBe(1);
    expect(s.players[0]?.stats.dishesWashed).toBe(0);
  });
});

describe("workWash", () => {
  it("keeps workTicks across a pause", () => {
    const s = newMatch();
    stationOf(s, SINK).dirtyPlates = 1;
    stationOf(s, 7).clean -= 1;
    repeat(60, () => workWash(s, 0, SINK, []));
    expect(stationOf(s, SINK).workTicks).toBe(60);
    repeat(90, () => workWash(s, 0, SINK, []));
    expect(stationOf(s, SINK).dirtyPlates).toBe(0);
  });

  it("throws when no dish rack stands beside the sink", () => {
    const s = newMatch();
    stationOf(s, RACK).type = "counter";
    stationOf(s, SINK).dirtyPlates = 1;
    expect(() => repeat(150, () => workWash(s, 0, SINK, []))).toThrow(/no dish rack/);
  });

  it("washes the plate first, then the bowl, and puts both on the rack beside the sink", () => {
    const s = newMatch();
    const sink = stationOf(s, SINK);
    sink.dirtyPlates = 1;
    sink.dirtyBowls = 1;
    stationOf(s, 7).clean -= 1; // those dishes came from the stacks, so counts stay conserved
    stationOf(s, 8).clean -= 1;
    const ev: GameEvent[] = [];
    repeat(149, () => workWash(s, 0, SINK, ev));
    expect(sink.workTicks).toBe(149);
    expect(ev).toEqual([]);
    const rack = stationOf(s, RACK);
    const stacks = [stationOf(s, 7).clean, stationOf(s, 8).clean];
    workWash(s, 0, SINK, ev);
    expect([rack.rackPlates, rack.rackBowls]).toEqual([1, 0]);
    expect(sink.dirtyPlates).toBe(0);
    expect(sink.dirtyBowls).toBe(1);
    expect(sink.workTicks).toBe(0);
    expect(ev).toEqual([{ e: "washDone", stationId: SINK }]);
    repeat(150, () => workWash(s, 0, SINK, ev));
    expect([rack.rackPlates, rack.rackBowls]).toEqual([1, 1]);
    expect([stationOf(s, 7).clean, stationOf(s, 8).clean]).toEqual(stacks);
    expect(sink.dirtyBowls).toBe(0);
    expect(ev).toHaveLength(2);
    expect(s.players[0]?.stats.dishesWashed).toBe(2);
    expect(workWash(s, 0, SINK, ev)).toBe(false);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("returns false for an empty sink and for a non-sink", () => {
    const s = newMatch();
    expect(workWash(s, 0, SINK, [])).toBe(false);
    stationOf(s, COUNTER).dirtyPlates = 1;
    expect(workWash(s, 0, COUNTER, [])).toBe(false);
  });

  it("of two sinks, each fills the rack beside it", () => {
    const level = withLevel(LEVEL_KITCHEN, {
      grid: [
        "##########",
        "#recokOPW#",
        "#1......2#",
        "#B..CC..R#",
        "#B..CC..K#",
        "#G......M#",
        "#3......4#",
        "#RKDTXFuS#",
        "##########",
      ],
    });
    const s = newMatch({ level });
    const sinks = s.level.stations.filter((st) => st.type === "sink");
    expect(sinks).toHaveLength(2);
    for (const sink of sinks) {
      sink.dirtyPlates = 1;
      repeat(150, () => workWash(s, 0, sink.id, []));
      const racks = s.level.stations.filter((st) => st.type === "dish-rack" && st.rackPlates > 0);
      expect(racks.map((r) => Math.abs(r.x - sink.x) + Math.abs(r.y - sink.y))).toEqual([1]);
      for (const r of racks) r.rackPlates = 0;
    }
  });
});

describe("workSpray", () => {
  it("puts the fire out on the 90th call", () => {
    const s = newMatch();
    burn(s, COUNTER);
    const ev: GameEvent[] = [];
    repeat(89, () => workSpray(s, 0, COUNTER, ev));
    const st = stationOf(s, COUNTER);
    expect(st.fire?.sprayTicks).toBe(89);
    expect(ev).toEqual([]);
    expect(workSpray(s, 0, COUNTER, ev)).toBe(true);
    expect(st.fire).toBeNull();
    expect(ev).toEqual([{ e: "fireOut", stationId: COUNTER }]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("keeps sprayTicks across a pause", () => {
    const s = newMatch();
    burn(s, COUNTER);
    repeat(40, () => workSpray(s, 0, COUNTER, []));
    expect(stationOf(s, COUNTER).fire?.sprayTicks).toBe(40);
    repeat(50, () => workSpray(s, 0, COUNTER, []));
    expect(stationOf(s, COUNTER).fire).toBeNull();
  });

  it("clamps burnTicks of an ingredient lying on a grill", () => {
    const s = newMatch();
    const grill = s.level.stations.find((st) => st.type === "grill");
    if (grill === undefined) throw new Error("fixture has a grill");
    const meat = putOn(s, grill.id, ingredientInit("pork"), { burnTicks: 900 });
    burn(s, grill.id);
    repeat(90, () => workSpray(s, 0, grill.id, []));
    expect(meat.burnTicks).toBe(480);
  });

  it("returns false on a station that is not burning", () => {
    const ev: GameEvent[] = [];
    expect(workSpray(newMatch(), 0, COUNTER, ev)).toBe(false);
    expect(ev).toEqual([]);
  });

  it.each([
    [840, 480],
    [300, 300],
  ])("clamps the pan's burnTicks %i to %i", (before, after) => {
    const s = newMatch();
    const pan = stationItem(s, STOVE_PAN);
    if (pan === null) throw new Error("fixture stove 16 should hold a pan");
    pan.burnTicks = before;
    burn(s, STOVE_PAN);
    repeat(90, () => workSpray(s, 0, STOVE_PAN, []));
    expect(getItem(s, pan.id).burnTicks).toBe(after);
    expect(stationOf(s, STOVE_PAN).fire).toBeNull();
  });
});
