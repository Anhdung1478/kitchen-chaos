// A chef hit by a car, through the real tick (milestone-12.md §B3): out for 120 ticks, the item beside
// the road, the body at the own spawn; and what may not happen to a chef who is out.
import type { LevelDef } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { PLAYER_FLAG } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { checkInvariants, getItem, heldItem, isFreeFloorTile, stationItem } from "../items";
import { TICK_DT } from "../physics";
import { buildSnapshot } from "../snapshot";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { runFuzz } from "../testing/fuzz";
import { give, ingredientInit, putIn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import { LEVEL_STREET } from "../testing/street";
import { getPlayer, removePlayer, setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
import type { MatchState, PlayerState, Slot } from "./types";

useFixtureContent();

/** Two lanes, rows 3 and 4. The van of row 3 starts 360 ticks into play and hits a chef at x 5.5 first. */
const ROAD: LevelDef = withLevel(LEVEL_OPEN, {
  id: "fx-road",
  grid: [
    "###########", // y 0
    "#1.......2#", // y 1
    "#.........#", // y 2
    "H:::::::::H", // y 3
    "H:::::::::H", // y 4
    "#.........#", // y 5
    "#3.......4#", // y 6
    "###########", // y 7
  ],
  environment: [
    {
      id: "cars",
      lanes: [
        { axis: "x", at: 3, direction: 1, everySeconds: 20, offsetSeconds: 6, vehicle: "van" },
        {
          axis: "x",
          at: 4,
          direction: -1,
          everySeconds: 20,
          offsetSeconds: 16,
          vehicle: "scooter",
        },
      ],
    },
  ],
  durationSeconds: 60,
});

function player(s: MatchState, slot: Slot): PlayerState {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p;
}

/** Playing, 359 ticks in: the first van enters on the next tick. */
function beforeTheVan(level = ROAD, slots: Slot[] = [0, 1]): MatchState {
  const s = newMatch({ level, slots });
  startPlaying(s);
  runTicks(s, 359);
  return s;
}

/** Ticks until `slot` is out; returns the events of the tick it was hit in. */
function untilHit(s: MatchState, slot: Slot, limit = 100): GameEvent[] {
  for (let i = 0; i < limit; i++) {
    const events = tickMatch(s, TICK_DT);
    if (player(s, slot).outUntilTick !== null) return events;
  }
  throw new Error(`slot ${slot} was not hit in ${limit} ticks`);
}

const quiet = (events: GameEvent[]): GameEvent[] =>
  events.filter((e) => e.e !== "orderNew" && e.e !== "orderExpired");

describe("a hit", () => {
  it("puts the chef at the own spawn, at rest and facing down, and says where it was", () => {
    const s = beforeTheVan(ROAD, [0, 1, 3]); // slot 3 has the third spawn
    placeChef(s, 3, 5.504, 3.5, 200);
    Object.assign(player(s, 3).body, { dashCooldownTicks: 60, vx: 0.001 });
    player(s, 3).input.lastPrep = true;
    const events = untilHit(s, 3);
    expect(quiet(events)).toEqual([{ e: "knockedOut", slot: 3, x: 550, y: 350 }]);
    expect(player(s, 3).body).toEqual({
      x: 1.5,
      y: 6.5,
      vx: 0,
      vy: 0,
      facing: 64,
      dashTicks: 0,
      dashCooldownTicks: 0,
    });
    expect(player(s, 3).outUntilTick).toBe(s.tick + 120);
    expect(player(s, 3).activity).toEqual({ chopping: false, washing: false, spraying: false });
    const snap = buildSnapshot(s, 0, true).players.find((p) => p.slot === 3);
    expect(snap).toMatchObject({ x: 150, y: 650, facing: 64 });
    expect((snap?.flags ?? 0) & PLAYER_FLAG.out).toBe(PLAYER_FLAG.out);
  });

  it("stops the work of that very tick", () => {
    const s = beforeTheVan();
    placeChef(s, 0, 5.5, 3.5, 0);
    give(s, 0, { kind: "extinguisher", def: "extinguisher", home: 1 });
    for (let i = 0; i < 100 && player(s, 0).outUntilTick === null; i++) {
      feed(s, 0, { prep: true });
      tickMatch(s, TICK_DT);
    }
    expect(player(s, 0).outUntilTick).not.toBeNull();
    expect(player(s, 0).activity.spraying).toBe(false);
  });

  it("the chef is back after exactly 120 ticks; until then the inputs are acknowledged and do nothing", () => {
    const s = beforeTheVan();
    placeChef(s, 0, 5.5, 3.5, 0);
    untilHit(s, 0);
    const spawn = { ...player(s, 0).body };
    const ack = player(s, 0).input.ackSeq;
    for (let i = 1; i < 120; i++) {
      feed(s, 0, { mx: 1, dash: true, interact: true, throw: true, prep: true });
      expect(quiet(tickMatch(s, TICK_DT)), `tick ${i}`).toEqual([]);
      expect(player(s, 0).input.ackSeq).toBe(ack + i);
      expect(player(s, 0).body).toEqual(spawn);
    }
    feed(s, 0, { mx: 1 });
    expect(quiet(tickMatch(s, TICK_DT))).toEqual([{ e: "chefBack", slot: 0 }]);
    expect(player(s, 0).body.x).toBeGreaterThan(spawn.x);
  });

  it("a disconnected chef is hit once, drops the item at once, and stays at the spawn", () => {
    const s = beforeTheVan();
    placeChef(s, 0, 5.5, 3.5, 0);
    const pork = give(s, 0, ingredientInit("pork"));
    setPlayerConnected(s, 0, false);
    const events = [...untilHit(s, 0), ...runTicks(s, 700)];
    expect(quiet(events)).toEqual([
      { e: "knockedOut", slot: 0, x: 550, y: 350 },
      { e: "place", slot: 0, itemId: pork.id },
      { e: "chefBack", slot: 0 },
    ]);
    expect(player(s, 0).body).toMatchObject({ x: 1.5, y: 1.5 });
  });

  it("a chef who stands on the spawn at the return is pushed aside, softly and without a second hit", () => {
    const s = beforeTheVan();
    placeChef(s, 0, 5.5, 3.5, 0);
    untilHit(s, 0);
    placeChef(s, 1, 1.5, 1.5, 0); // the spawn of slot 0, one tile from two walls
    expect(quiet(runTicks(s, 119))).toEqual([]);
    expect(player(s, 1).body).toMatchObject({ x: 1.5, y: 1.5 }); // nobody is there to push yet
    const events = runTicks(s, 1);
    expect(quiet(events)).toEqual([{ e: "chefBack", slot: 0 }]);
    const [a, b] = [player(s, 0).body, player(s, 1).body];
    expect(b.x).toBeGreaterThan(a.x);
    for (let i = 0; i < 120; i++) {
      expect(quiet(runTicks(s, 1))).toEqual([]);
      for (const body of [a, b]) {
        // Clear of the walls of row 0 and column 0 by the chef's radius.
        expect(body.x).toBeGreaterThanOrEqual(1.35 - 1e-9);
        expect(body.y).toBeGreaterThanOrEqual(1.35 - 1e-9);
      }
    }
    const apart = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
    expect(apart).toBeGreaterThanOrEqual(0.7 - 1e-6);
    expect([player(s, 0).outUntilTick, player(s, 1).outUntilTick]).toEqual([null, null]);
  });

  it("a player may leave while out, and never comes back", () => {
    const s = beforeTheVan();
    placeChef(s, 0, 5.5, 3.5, 0);
    untilHit(s, 0);
    removePlayer(s, 0);
    expect(quiet(runTicks(s, 200))).toEqual([{ e: "playerLeft", slot: 0 }]);
  });
});

describe("the item of a chef who is hit", () => {
  it("falls beside a two-lane road, past the road tiles", () => {
    for (const [y, row] of [
      [3.5, 2],
      [4.4, 5],
    ] as const) {
      const s = beforeTheVan();
      placeChef(s, 0, 5.5, y, 0);
      const pork = give(s, 0, ingredientInit("pork"));
      const events = untilHit(s, 0, 800);
      expect(quiet(events).map((e) => e.e)).toEqual(["knockedOut", "place"]);
      expect(getItem(s, pork.id).loc).toEqual({ kind: "onFloor", tx: 5, ty: row });
      expect(getItem(s, pork.id).lastHandler).toBe(0);
      expect(heldItem(s, 0)).toBeNull();
      expect(checkInvariants(s)).toEqual([]);
    }
  });

  it("a pot is never lost: with nothing but road left it comes back at its stove", () => {
    const s = beforeTheVan(LEVEL_STREET);
    const pot = [...s.items.values()].find((i) => i.def === "pot");
    if (pot === undefined || pot.home === null) throw new Error("no pot");
    const home = pot.home;
    for (let y = 2; y <= 11; y++) {
      if (y === 6 || y === 7) continue;
      for (let x = 1; x <= 10; x++) {
        if (isFreeFloorTile(s, x, y)) putOnFloor(s, x, y, ingredientInit("rice"));
      }
    }
    // Into the hands of the chef who stands on the road.
    const station = s.level.stations[home - 1];
    if (station === undefined) throw new Error("no stove");
    station.itemId = null;
    pot.loc = { kind: "held", slot: 0 };
    player(s, 0).heldItemId = pot.id;
    putIn(s, pot.id, ingredientInit("rice"));
    placeChef(s, 0, 5.5, 6.5, 0);
    expect(checkInvariants(s)).toEqual([]);

    const events = untilHit(s, 0);
    expect(quiet(events).map((e) => e.e)).toEqual(["knockedOut"]);
    expect(s.pendingRespawns.map((r) => r.def)).toEqual(["pot"]);
    expect(checkInvariants(s)).toEqual([]);
    runTicks(s, 180);
    expect(stationItem(s, home)?.def).toBe("pot");
  });

  it("an item that lies on the road stays there under the cars", () => {
    const s = beforeTheVan();
    const pork = putOnFloor(s, 5, 3, ingredientInit("pork"));
    runTicks(s, 1300); // two vans and a scooter
    expect(getItem(s, pork.id).loc).toEqual({ kind: "onFloor", tx: 5, ty: 3 });
  });
});

describe("throwing", () => {
  it("food flies over the road and through a car", () => {
    const s = beforeTheVan();
    runTicks(s, 50); // the van is at x 3.8
    placeChef(s, 0, 4.5, 2.4, 64);
    placeChef(s, 1, 8.5, 1.5, 0);
    const pork = give(s, 0, ingredientInit("pork"));
    feed(s, 0, { throw: true });
    const events = runTicks(s, 60);
    expect(quiet(events).map((e) => e.e)).toEqual(["throw"]);
    // 5 tiles down from y 2.4 is the bottom wall; it lands before it.
    expect(getItem(s, pork.id).loc).toEqual({ kind: "onFloor", tx: 4, ty: 6 });
  });

  it("a chef who is out catches nothing, and catches again when back", () => {
    for (const out of [true, false]) {
      const s = beforeTheVan();
      placeChef(s, 0, 4.5, 1.5, 128);
      placeChef(s, 1, 1.5, 1.5, 0);
      player(s, 1).outUntilTick = out ? s.tick + 50 : null;
      const pork = give(s, 0, ingredientInit("pork"));
      feed(s, 0, { throw: true });
      const caught = runTicks(s, 40).some((e) => e.e === "catch");
      expect(caught).toBe(!out);
      expect(getItem(s, pork.id).loc.kind).toBe(out ? "onFloor" : "held");
    }
  });
});

describe("the fuzz on the street", () => {
  const OPTIONS = { level: LEVEL_STREET, slots: [0, 1, 2, 3] as Slot[], ticks: 8000 };

  it.each([1, 2, 3])("seed %i: four random chefs, 8,000 ticks, no violation", (seed) => {
    const r = runFuzz({
      ...OPTIONS,
      seed,
      check: (s) =>
        s.players.flatMap((p) => {
          const spawn = s.level.spawns[p.spawnIndex];
          if (p.outUntilTick === null || spawn === undefined) return [];
          const bad: string[] = [];
          if (p.body.x !== spawn.x + 0.5 || p.body.y !== spawn.y + 0.5)
            bad.push("out, not at spawn");
          if (p.heldItemId !== null) bad.push("out with an item");
          return bad;
        }),
    });
    expect(r.violations, r.replay ?? "").toEqual([]);
    expect(r.refusedInputs).toBe(0);
    expect(r.eventCounts["knockedOut"] ?? 0).toBeGreaterThan(0);
    expect(r.eventCounts["chefBack"] ?? 0).toBeGreaterThan(0);
  });

  it("is deterministic: a run twice gives the same hash after every tick", () => {
    const o = { ...OPTIONS, seed: 4, ticks: 2000, traceHashes: true };
    const a = runFuzz(o);
    expect(runFuzz(o).hashes).toEqual(a.hashes);
  });
});
