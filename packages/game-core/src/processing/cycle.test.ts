import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { resolveInteract } from "../interaction/apply";
import { checkInvariants, heldItem, stationOf } from "../items";
import { tryServe } from "../orders";
import { useFixtureContent } from "../testing/content";
import { give, ingredientInit, putIn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { tickReturnsAndRespawns } from "./respawn";
import { workWash } from "./work";

useFixtureContent();

describe("the plate cycle", () => {
  it("serve, dirty return, take, load sink, wash, rack, stack: 3 plates again", () => {
    const s = newMatch();
    const ok = () => expect(checkInvariants(s)).toEqual([]);
    ok();
    s.tick = 300;
    s.orders = [
      { id: 1, recipeId: "fried-rice", spawnTick: 200, durationTicks: 4800, expiresAtTick: 5000 },
    ];
    s.nextOrderId = 2;
    const plates = stationOf(s, 7);
    plates.clean -= 1;
    const plate = give(s, 0, { kind: "container", def: "plate", home: 7 });
    putIn(s, plate.id, ingredientInit("rice", "cooked"), { method: "boil" });
    putIn(s, plate.id, ingredientInit("egg", "cooked"), { method: "fry" });
    putIn(s, plate.id, ingredientInit("carrot", "chopped"));
    putIn(s, plate.id, ingredientInit("onion", "chopped"));
    ok();

    const events: GameEvent[] = [];
    expect(tryServe(s, 0, plate.id, events)).toBe(true);
    ok();
    expect(plates.clean).toBe(2);
    expect(s.pendingReturns).toHaveLength(1);

    for (let i = 0; i < 420; i += 1) {
      s.tick += 1;
      tickReturnsAndRespawns(s, events);
      ok();
      expect(stationOf(s, 21).dirtyPlates).toBe(i === 419 ? 1 : 0);
    }
    expect(s.pendingReturns).toEqual([]);

    placeChef(s, 0, 3.5, 6.5, 64);
    const e: GameEvent[] = [];
    resolveInteract(s, 0, e);
    ok();
    expect(heldItem(s, 0)).toMatchObject({ kind: "dirty-stack", dirty: { plates: 1, bowls: 0 } });
    expect(stationOf(s, 21).dirtyPlates).toBe(0);

    placeChef(s, 0, 2.5, 6.5, 64);
    resolveInteract(s, 0, e);
    ok();
    expect(heldItem(s, 0)).toBeNull();
    expect(stationOf(s, 20).dirtyPlates).toBe(1);

    const wash: GameEvent[] = [];
    for (let i = 0; i < 150; i += 1) {
      s.tick += 1;
      workWash(s, 0, 20, wash);
      tickReturnsAndRespawns(s, wash);
      ok();
    }
    const rack = stationOf(s, 19);
    expect([plates.clean, rack.rackPlates]).toEqual([2, 1]);
    expect(wash).toEqual([{ e: "washDone", stationId: 20 }]);

    // From the rack into the hands, and back on the stack.
    placeChef(s, 0, 1.5, 6.5, 64);
    resolveInteract(s, 0, e);
    ok();
    expect(heldItem(s, 0)).toMatchObject({ def: "plate", home: 7 });
    s.tick += 60;
    placeChef(s, 0, 7.5, 2.5, 192);
    resolveInteract(s, 0, e);
    ok();
    expect([plates.clean, rack.rackPlates]).toEqual([3, 0]);
  });
});
