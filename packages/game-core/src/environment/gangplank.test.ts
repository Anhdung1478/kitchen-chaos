import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { checkInvariants, floorItemAt, getItem, moveItem, stationItem, stationOf } from "../items";
import { getPlayer, type MatchState, type Slot } from "../match";
import { isSolid } from "../physics";
import { tickReturnsAndRespawns } from "../processing";
import { useFixtureContent } from "../testing/content";
import { LEVEL_WATER } from "../testing/fixtures";
import { ingredientInit, putIn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { gangplank } from "./gangplank";
import type { EnvRuntime } from "./types";

useFixtureContent();

// LEVEL_WATER: the plank "=" is tile (4,2), between water at (4,1), (4,3), (4,4). Station ids in
// row-major order: X 1, U (stove, holds the pot) 2, B 3, crate k 4, C 5, P (plate stack) 6.
// The gangplank is extended 10 s (600 ticks) and retracted 8 s (480 ticks); startsAtTick = 181.
const STOVE = 2;
const PLATES = 6;

function setup(slots?: Slot[]): { s: MatchState; env: EnvRuntime } {
  const s = newMatch({ level: LEVEL_WATER, slots });
  const def = s.level.def.environment[0];
  if (def === undefined) throw new Error("LEVEL_WATER has no environment");
  const env = gangplank.init(def, s.level, s.startsAtTick);
  s.env = [env];
  return { s, env };
}

/** Ticks the mechanic once for every tick after s.tick up to `to`. */
function runTo(s: MatchState, env: EnvRuntime, to: number, events: GameEvent[] = []): void {
  for (let t = s.tick + 1; t <= to; t++) {
    s.tick = t;
    gangplank.tick(env, s, events);
  }
}

function body(s: MatchState, slot: Slot) {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p.body;
}

describe("gangplank.init", () => {
  it("starts extended at startsAtTick with the level's plank tiles", () => {
    const { env } = setup();
    expect(env).toMatchObject({
      id: "gangplank",
      phase: 0,
      sinceTick: 181,
      tiles: [{ x: 4, y: 2 }],
    });
    expect(env.def).toEqual(LEVEL_WATER.environment[0]);
  });

  it("starts retracted (phase 1) when startsExtended is false", () => {
    const s = newMatch({ level: LEVEL_WATER });
    const env = gangplank.init(
      { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: false },
      s.level,
      181,
    );
    expect(env.phase).toBe(1);
    expect(env.sinceTick).toBe(181);
  });
});

describe("gangplank.tick: the cycle", () => {
  it("stays extended through tick 780, retracts at 781 and extends again at 1261", () => {
    const { s, env } = setup();
    const events: GameEvent[] = [];
    runTo(s, env, 780, events);
    expect(env).toMatchObject({ phase: 0, sinceTick: 181 });
    expect(isSolid(s.level.world, 4, 2)).toBe(false);
    runTo(s, env, 781, events);
    expect(env).toMatchObject({ phase: 1, sinceTick: 781 });
    expect(isSolid(s.level.world, 4, 2)).toBe(true);
    runTo(s, env, 1260, events);
    expect(env).toMatchObject({ phase: 1, sinceTick: 781 });
    runTo(s, env, 1261, events);
    expect(env).toMatchObject({ phase: 0, sinceTick: 1261 });
    expect(isSolid(s.level.world, 4, 2)).toBe(false);
    expect(events).toEqual([]);
  });

  it("leaves the chefs off the plank alone", () => {
    const { s, env } = setup();
    const before = s.players.map((p) => ({ ...p.body }));
    runTo(s, env, 781);
    expect(s.players.map((p) => p.body)).toEqual(before);
  });
});

describe("gangplank.tick: chefs on a retracting plank", () => {
  it("moves a chef centred on the plank to the nearest deck tile (tie → lower x) at rest", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    placeChef(s, 0, 4.5, 2.5, 0);
    body(s, 0).vx = 2;
    body(s, 0).vy = -1;
    runTo(s, env, 781);
    expect(body(s, 0)).toMatchObject({ x: 3.5, y: 2.5, vx: 0, vy: 0 });
  });

  it("moves a chef on the far half of the plank to the far deck (nearest to the chef)", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    placeChef(s, 1, 4.9, 2.1, 0);
    runTo(s, env, 781);
    expect(body(s, 1)).toMatchObject({ x: 5.5, y: 2.5, vx: 0, vy: 0 });
  });

  it("pushes a chef that only overlaps the plank out by tile collision", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    placeChef(s, 0, 3.8, 2.5, 0); // centre on (3,2), right edge at 4.15: overlaps the plank
    runTo(s, env, 781);
    expect(body(s, 0).x).toBeCloseTo(3.65, 12); // 4 − chefRadius
    expect(body(s, 0).y).toBe(2.5);
  });

  it("does not move a chef that was removed from the match", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    placeChef(s, 0, 4.5, 2.5, 0);
    const p = getPlayer(s, 0);
    if (p === null) throw new Error("no player 0");
    p.present = false;
    runTo(s, env, 781);
    expect(p.body).toMatchObject({ x: 4.5, y: 2.5 });
  });
});

describe("gangplank.tick: items on a retracting plank", () => {
  it("destroys an ingredient lying on the plank", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    const pork = putOnFloor(s, 4, 2, ingredientInit("pork"));
    runTo(s, env, 781);
    expect(s.items.has(pork.id)).toBe(false);
    expect(floorItemAt(s, 4, 2)).toBeNull();
    expect(checkInvariants(s)).toEqual([]);
  });

  it("destroys bread and its fillings, lying on the plank, and nothing comes back", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    const bread = putOnFloor(s, 4, 2, ingredientInit("bread", "cooked"));
    const fillings = [
      putIn(s, bread.id, ingredientInit("pork", "cooked")),
      putIn(s, bread.id, ingredientInit("cucumber", "chopped")),
    ];
    runTo(s, env, 781);
    for (const { id } of [bread, ...fillings]) {
      expect(s.items.has(id)).toBe(false);
      expect(s.snapshot.removedItems).toContain(id);
    }
    expect(s.pendingRespawns).toEqual([]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("sends a plate to the water: one clean plate is back on its stack 180 ticks later", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    stationOf(s, PLATES).clean -= 1;
    const plate = putOnFloor(s, 4, 2, { kind: "container", def: "plate", home: PLATES });
    const clean = stationOf(s, PLATES).clean;
    runTo(s, env, 781);
    expect(s.items.has(plate.id)).toBe(false);
    expect(s.pendingRespawns).toEqual([
      { def: "plate", homeStationId: PLATES, atTick: 961, dirty: null },
    ]);
    expect(checkInvariants(s)).toEqual([]);
    s.tick = 960;
    tickReturnsAndRespawns(s, []);
    expect(stationOf(s, PLATES).clean).toBe(clean);
    s.tick = 961;
    tickReturnsAndRespawns(s, []);
    expect(stationOf(s, PLATES).clean).toBe(clean + 1);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("sends the pot to the water: a new pot is on its stove 180 ticks later", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    const pot = stationItem(s, STOVE);
    if (pot === null) throw new Error("stove 2 holds no pot");
    expect(pot.def).toBe("pot");
    moveItem(s, pot.id, { kind: "onFloor", tx: 4, ty: 2 });
    runTo(s, env, 781);
    expect(s.items.has(pot.id)).toBe(false);
    expect(checkInvariants(s)).toEqual([]);
    s.tick = 960;
    tickReturnsAndRespawns(s, []);
    expect(stationItem(s, STOVE)).toBeNull();
    s.tick = 961;
    tickReturnsAndRespawns(s, []);
    const fresh = stationItem(s, STOVE);
    expect(fresh).toMatchObject({ def: "pot", home: STOVE });
    expect(fresh?.id).not.toBe(pot.id);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("leaves items off the plank where they are", () => {
    const { s, env } = setup();
    runTo(s, env, 780);
    const pork = putOnFloor(s, 3, 2, ingredientInit("pork"));
    runTo(s, env, 781);
    expect(getItem(s, pork.id).loc).toEqual({ kind: "onFloor", tx: 3, ty: 2 });
  });
});

describe("gangplank.isWalkableAt", () => {
  it.each([
    [180, true], // before the clock starts: the current phase
    [700, true],
    [780, true],
    [781, false],
    [1260, false],
    [1261, true],
    [1860, true],
    [1861, false],
    [2000, false], // 1819 ticks in: phase 0 after 1080, phase 1 from 1680
    [2341, true],
  ])("from the initial state, at tick %i → %s", (atTick, walkable) => {
    const { env } = setup();
    expect(gangplank.isWalkableAt(env, 4, 2, atTick)).toBe(walkable);
  });

  it("does not change the runtime", () => {
    const { env } = setup();
    const before = { ...env, tiles: env.tiles.map((t) => ({ ...t })) };
    gangplank.isWalkableAt(env, 4, 2, 5000);
    expect(env).toEqual(before);
  });

  it("agrees with the server's tick at every tick, from any snapshot", () => {
    const { s, env } = setup();
    const snaps = [gangplank.toSnap(env)];
    for (let t = 182; t <= 4000; t++) {
      s.tick = t;
      gangplank.tick(env, s, []);
      const walkable = !isSolid(s.level.world, 4, 2);
      expect(walkable).toBe(env.phase === 0);
      for (const snap of snaps) {
        const fromSnap = gangplank.fromSnap(snap, s.level);
        if (gangplank.isWalkableAt(fromSnap, 4, 2, t) !== walkable) {
          throw new Error(`tick ${t}: snapshot ${JSON.stringify(snap)} disagrees`);
        }
      }
      if (t % 97 === 0) snaps.push(gangplank.toSnap(env));
    }
  });
});

describe("gangplank.toSnap / fromSnap", () => {
  it("writes { id, phase, since }", () => {
    const { s, env } = setup();
    runTo(s, env, 781);
    expect(gangplank.toSnap(env)).toEqual({ id: "gangplank", phase: 1, since: 781 });
  });

  it("round-trips", () => {
    const { s, env } = setup();
    runTo(s, env, 781);
    expect(gangplank.fromSnap(gangplank.toSnap(env), s.level)).toEqual(env);
  });

  it("rejects a phase that is not 0 or 1", () => {
    const { s } = setup();
    expect(() => gangplank.fromSnap({ id: "gangplank", phase: 2, since: 181 }, s.level)).toThrow(
      /phase/,
    );
  });
});
