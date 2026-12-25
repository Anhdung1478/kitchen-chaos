import type { ItemSnap, StationSnap } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { moveItem } from "../items";
import { getPlayer, type MatchState } from "../match";
import { createRng } from "../rng";
import { buildSnapshot } from "../snapshot";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_WATER } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { throwAimFor } from "./aim";
import { advanceFlight, type FlightEnd } from "./flight";
import { resolveThrow, stepFlights } from "./throw";

useFixtureContent();

/** throwAimFor for slot 0, from its snapshot, as the client calls it. */
function aim(state: MatchState): FlightEnd | null {
  const snap = buildSnapshot(state, 0, true);
  const player = getPlayer(state, 0);
  if (player === null) throw new Error("no chef");
  return throwAimFor({
    slot: 0,
    body: player.body,
    level: state.level,
    items: new Map((snap.items ?? []).map((i: ItemSnap) => [i.id, i])),
    stations: new Map((snap.stations ?? []).map((s: StationSnap) => [s.id, s])),
    chefs: snap.players.map((p) => ({ ...p, x: p.x / 100, y: p.y / 100 })),
  });
}

describe("throwAimFor", () => {
  function setup(): MatchState {
    const s = newMatch(); // LEVEL_KITCHEN: counter 10 at (4,3), pot on stove 12 at (8,3)
    placeChef(s, 0, 1.5, 2.5, 0);
    placeChef(s, 1, 8.5, 6.5, 0);
    return s;
  }

  it("names the chef who will catch it", () => {
    const s = setup();
    give(s, 0, ingredientInit("pork"));
    placeChef(s, 1, 4.5, 2.5, 128);
    expect(aim(s)).toEqual({ by: "chef", slot: 1 });
  });

  it("names the station it will land on, or the cookware there that takes it", () => {
    const s = setup();
    give(s, 0, ingredientInit("rice"));
    placeChef(s, 0, 2.5, 3.5, 0);
    expect(aim(s)).toEqual({ by: "station", stationId: 10 });
    placeChef(s, 0, 6.5, 3.5, 0);
    expect(aim(s)).toEqual({ by: "station", stationId: 12 });
  });

  it("says miss when nothing takes it: open floor, a taken counter, a chef who cannot catch", () => {
    const s = setup();
    give(s, 0, ingredientInit("pork"));
    expect(aim(s)).toEqual({ by: "miss" });
    placeChef(s, 1, 4.5, 2.5, 0); // the back to it
    expect(aim(s)).toEqual({ by: "miss" });
    placeChef(s, 1, 4.5, 2.5, 128);
    give(s, 1, ingredientInit("egg"));
    expect(aim(s)).toEqual({ by: "miss" });
    putOn(s, 10, ingredientInit("egg"));
    placeChef(s, 0, 2.5, 3.5, 0);
    expect(aim(s)).toEqual({ by: "miss" });
  });

  it("is null with nothing in the hands, or something that cannot be thrown", () => {
    const s = setup();
    expect(aim(s)).toBeNull();
    moveItem(s, 1, { kind: "held", slot: 0 }); // the pot
    expect(aim(s)).toBeNull();
    const t = setup();
    const bread = give(t, 0, ingredientInit("bread", "cooked"));
    expect(aim(t)).toEqual({ by: "miss" });
    putIn(t, bread.id, ingredientInit("pork", "cooked"));
    expect(aim(t)).toBeNull();
  });
});

describe("throwAimFor agrees with the throw on the server", () => {
  const FOOD = ["pork", "rice", "egg", "bread", "carrot", "shrimp"];

  /** What took the item in the end; the thrower's slot is 0. */
  function ended(s: MatchState, id: number): FlightEnd {
    for (let i = 0; i < 60; i++) {
      const from = s.items.get(id)?.loc;
      stepFlights(s, []);
      const loc = s.items.get(id)?.loc;
      if (loc?.kind === "flying") continue;
      if (loc?.kind === "held") return { by: "chef", slot: loc.slot };
      if (loc?.kind === "inContainer") {
        const vessel = s.items.get(loc.containerId)?.loc;
        if (vessel?.kind !== "onStation") throw new Error("a vessel in the air");
        return { by: "station", stationId: vessel.stationId };
      }
      if (loc === undefined || from?.kind !== "flying") return { by: "miss" };
      if (loc.kind !== "onStation") throw new Error(`the throw ended ${loc.kind}`);
      const st = s.level.stations[loc.stationId - 1];
      const last = advanceFlight(from); // where its last step ended
      const over = st?.x === Math.floor(last.x) && st.y === Math.floor(last.y);
      return over ? { by: "station", stationId: loc.stationId } : { by: "miss" };
    }
    throw new Error("still flying");
  }

  it.each([
    ["LEVEL_KITCHEN", LEVEL_KITCHEN],
    ["LEVEL_WATER", LEVEL_WATER],
  ])(
    "%s: 3,000 random throws among random chefs and full, empty and burning stations",
    (_n, level) => {
      const rng = createRng(77);
      const seen = { chef: 0, station: 0, miss: 0 };
      for (let run = 0; run < 3000; run++) {
        const s = newMatch({ level, slots: [0, 1, 2, 3] });
        const floor: [number, number][] = [];
        for (let y = 0; y < s.level.height; y++) {
          for (let x = 0; x < s.level.width; x++) {
            const i = y * s.level.width + x;
            if (s.level.tiles[i] === "floor" && s.level.stationIdAt[i] === 0) floor.push([x, y]);
          }
        }
        for (const st of s.level.stations) {
          if (st.type === "counter" || st.type === "crate") {
            if (st.itemId === null && rng.next() < 0.4) putOn(s, st.id, ingredientInit("onion"));
          }
          if (rng.next() < 0.1 && st.type === "counter")
            st.fire = { spreadTicks: 0, sprayTicks: 0 };
        }
        for (const p of s.players) {
          const [x, y] = floor[rng.int(floor.length)] ?? [1, 1];
          const at = [x + (35 + rng.int(31)) / 100, y + (35 + rng.int(31)) / 100] as const;
          placeChef(s, p.slot, at[0], at[1], rng.int(256));
          if (p.slot === 0) continue;
          if (rng.next() < 0.2) give(s, p.slot, ingredientInit("onion"));
          if (rng.next() < 0.1) p.connected = false;
          if (rng.next() < 0.1) p.outUntilTick = s.tick + 60;
        }
        const item = give(s, 0, ingredientInit(FOOD[rng.int(FOOD.length)] ?? "pork"));
        const said = aim(s);
        if (said === null) throw new Error("no aim for an ingredient");
        resolveThrow(s, 0, []);
        const did = ended(s, item.id);
        expect(did, `run ${run}`).toEqual(said);
        seen[said.by] += 1;
      }
      for (const n of Object.values(seen)) expect(n, JSON.stringify(seen)).toBeGreaterThan(50);
    },
  );
});
