// The turning planks (milestone-12.md §B4). With restSeconds 5 and a quarter turn of 0.8 s one step
// lasts 300 + 48 = 348 ticks; play begins at tick 181, so the planks start to turn at 481, 829, 1177
// and rest again at 529, 877, 1225.
import type { LevelDef } from "@kc/game-content";
import type { EnvSnap, InputMsg } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { loadLevel, type LevelRuntime } from "../level";
import { checkInvariants, floorItemAt, moveItem, stationItem, stationOf } from "../items";
import { getPlayer, queueInput, tickMatch, type MatchState, type Slot } from "../match";
import { isSolid, stepMovement, TICK_DT, toMoveInput, type ChefBody } from "../physics";
import { tickReturnsAndRespawns } from "../processing";
import { LEVEL_BALLOONS } from "../testing/balloons";
import { useFixtureContent } from "../testing/content";
import { withLevel } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { LEVEL_PLANKS } from "../testing/mechanicLevels";
import { feed, runTicks } from "../testing/run";
import { applyEnvSnaps, predictEnvStep } from "./mechanics";
import { envSnaps } from "./snaps";
import { planksAt, turningPlanks } from "./turningPlanks";
import type { TurningPlanksRuntime } from "./types";

useFixtureContent();

function planksOf(s: MatchState): TurningPlanksRuntime {
  const env = s.env[0];
  if (env?.id !== "turning-planks") throw new Error("no turning planks");
  return env;
}

function body(s: MatchState, slot: Slot): ChefBody {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p.body;
}

/** Ticks only the mechanic, once for every tick after s.tick up to `to`. */
function runTo(s: MatchState, to: number): void {
  for (let t = s.tick + 1; t <= to; t++) {
    s.tick = t;
    turningPlanks.tick(planksOf(s), s, []);
  }
}

/** The walkable tiles of the mechanic in the server's world, as "x,y". */
function walkable(s: MatchState): string[] {
  return planksOf(s)
    .tiles.filter((t) => !isSolid(s.level.world, t.x, t.y))
    .map((t) => `${t.x},${t.y}`);
}

const A = ["4,1", "5,1", "6,1"];
const B = ["4,3", "5,3", "6,3"];

describe("planksAt", () => {
  const level = (): LevelRuntime => loadLevel(LEVEL_PLANKS, 2);
  const at = (ticksSinceStart: number) => {
    const def = LEVEL_PLANKS.environment[0];
    if (def?.id !== "turning-planks") throw new Error("no def");
    const [plank, ...others] = planksAt(level(), def, ticksSinceStart);
    expect(others).toEqual([]);
    return plank;
  };
  // Directions E, S, E, N: they join, join, join, and point into the sky.
  const ORDER = ["E", "S", "E", "N"] as const;

  it("goes through the directions over three full cycles", () => {
    for (let k = 0; k < 12; k++) {
      const start = k * 348;
      const from = ORDER[k % 4];
      const to = ORDER[(k + 1) % 4];
      const joined = k % 4 !== 3;
      const rest = { index: 0, from, to, turned: 0, joined };
      expect(at(start)).toEqual({ ...rest, warning: false });
      expect(at(start + 299)).toEqual({ ...rest, warning: joined });
      const turning = { index: 0, from, to, joined: false, warning: false };
      expect(at(start + 300)).toEqual({ ...turning, turned: 0 });
      expect(at(start + 324)).toEqual({ ...turning, turned: 0.5 });
      expect(at(start + 347)).toEqual({ ...turning, turned: 47 / 48 });
    }
  });

  it.each<[number, "E" | "S", number, boolean]>([
    // ticks since start, from, turned, joined
    [299, "E", 0, true],
    [299.5, "E", 0, true], // still resting: the turn begins at 300
    [300, "E", 0, false],
    [300.5, "E", 0.5 / 48, false],
    [347, "E", 47 / 48, false],
    [347.5, "E", 47.5 / 48, false],
    [347.99, "E", 47.99 / 48, false],
    [348, "S", 0, true], // it has arrived: turned 1 from E is turned 0 from S
    [348.5, "S", 0, true],
  ])("at %d ticks is at %s, turned %d", (ticksSinceStart, from, turned, joined) => {
    const plank = at(ticksSinceStart);
    expect(plank).toMatchObject({ from, joined, warning: joined && ticksSinceStart % 348 >= 210 });
    expect(plank?.to).toBe(from === "E" ? "S" : "E");
    expect(plank?.turned).toBeCloseTo(turned, 9);
  });

  it("never turns past 1 or back, and tells a turning tick half a tick later", () => {
    let before = 0;
    for (let e = 300; e < 348; e += 0.125) {
      const turned = at(e)?.turned ?? -1;
      expect(turned).toBeGreaterThanOrEqual(before);
      expect(turned).toBeLessThanOrEqual(1);
      before = turned;
    }
    for (let tick = 0; tick < 3 * 348; tick++) {
      expect((at(tick + 0.5)?.turned ?? 0) > 0).toBe(tick % 348 >= 300);
    }
  });

  it("warns in the last 90 ticks of a rest in a joining direction, and only then", () => {
    expect(at(209)?.warning).toBe(false);
    expect(at(210)?.warning).toBe(true);
    expect(at(3 * 348 + 250)?.warning).toBe(false); // resting into the sky
  });

  it("rests in the first direction before play begins", () => {
    expect(at(-180)).toEqual(at(0));
  });

  it("gives every plank, in the order of the def", () => {
    const def = LEVEL_BALLOONS.environment[0];
    if (def?.id !== "turning-planks") throw new Error("no def");
    const planks = planksAt(loadLevel(LEVEL_BALLOONS, 2), def, 0);
    expect(planks.map((p) => [p.index, p.from, p.to, p.joined])).toEqual([
      [0, "E", "N", true],
      [1, "W", "N", true],
    ]);
  });
});

describe("the walkable tiles", () => {
  const EAST = ["3,2", "4,2", "5,2"];
  const SOUTH = ["3,2", "3,3", "3,4"];

  it.each<[number, string[]]>([
    [1, EAST], // countdown
    [181, EAST],
    [480, EAST],
    [481, []], // turning
    [528, []],
    [529, SOUTH],
    [828, SOUTH],
    [829, []],
    [877, EAST],
    [1225, []], // resting into the sky, north
    [1524, []],
    [1573, EAST], // the cycle starts again
  ])("at tick %i are %j, on the server and by isWalkableAt", (tick, tiles) => {
    const s = newMatch({ level: LEVEL_PLANKS });
    runTo(s, tick);
    expect(walkable(s).sort()).toEqual(tiles);
    const env = planksOf(s);
    const told = env.tiles
      .filter((t) => turningPlanks.isWalkableAt(env, t.x, t.y, tick))
      .map((t) => `${t.x},${t.y}`);
    expect(told.sort()).toEqual(tiles);
  });

  it("are the server's on every tick of 60 s, from any snapshot", () => {
    const s = newMatch({ level: LEVEL_PLANKS });
    const snaps: EnvSnap[] = envSnaps(s);
    for (let tick = 1; tick <= 181 + 3600; tick++) {
      tickMatch(s, TICK_DT);
      expect(s.tick).toBe(tick);
      const env = planksOf(s);
      for (const snap of snaps) {
        const client = turningPlanks.fromSnap(snap, s.level);
        for (const t of env.tiles) {
          if (
            turningPlanks.isWalkableAt(client, t.x, t.y, tick) === isSolid(s.level.world, t.x, t.y)
          ) {
            throw new Error(`tick ${tick}: (${t.x},${t.y}) differs for ${JSON.stringify(snap)}`);
          }
        }
      }
      if (tick % 397 === 0) snaps.push(...envSnaps(s));
    }
  });

  it.each<[number, string[]]>([
    [500, []], // the middle of the first turn
    [700, ["3,2", "3,3", "3,4"]], // resting to the south
    [1000, ["3,2", "4,2", "5,2"]], // resting to the east again
  ])("are the server's for a client that joins at tick %i", (tick, tiles) => {
    const s = newMatch({ level: LEVEL_PLANKS });
    runTicks(s, tick);
    const client = loadLevel(LEVEL_PLANKS, 2);
    applyEnvSnaps(client.world, client, envSnaps(s), tick);
    expect(client.world.solid).toEqual(s.level.world.solid);
    const open = planksOf(s).tiles.filter((t) => !isSolid(client.world, t.x, t.y));
    expect(open.map((t) => `${t.x},${t.y}`).sort()).toEqual(tiles);
  });

  it("leave one plank and take the other in the same tick", () => {
    const def = LEVEL_BALLOONS.environment[0];
    if (def?.id !== "turning-planks") throw new Error("no def");
    const [a, b] = def.planks;
    if (a === undefined || b === undefined) throw new Error("no planks");
    const level: LevelDef = withLevel(LEVEL_BALLOONS, {
      environment: [{ ...def, planks: [a, { ...b, directions: ["N", "W"] }] }],
    });
    const s = newMatch({ level });
    runTo(s, 480);
    expect(walkable(s).sort()).toEqual(A);
    runTo(s, 481);
    expect(walkable(s)).toEqual([]);
    runTo(s, 529);
    expect(walkable(s).sort()).toEqual(B);
    runTo(s, 877);
    expect(walkable(s).sort()).toEqual(A);
  });
});

describe("a plank that starts to turn under chefs", () => {
  it.each([
    [4.5, 3.5], // the pivot: one tile from the near basket
    [5.5, 3.5], // the middle: two tiles from both, the tie goes to the lower x
    [5.6, 7.5], // past the middle: the far basket is nearer
    [6.5, 7.5],
  ])("puts a chef at x %f on the basket at x %f, at rest", (x, to) => {
    const s = newMatch({ level: LEVEL_BALLOONS });
    runTo(s, 480);
    placeChef(s, 0, x, 1.5, 0);
    body(s, 0).vx = 2;
    body(s, 0).vy = -1;
    runTo(s, 481);
    expect(body(s, 0)).toMatchObject({ x: to, y: 1.5, vx: 0, vy: 0 });
  });

  it("moves the chefs of both planks in the same tick", () => {
    const s = newMatch({ level: LEVEL_BALLOONS });
    runTo(s, 480);
    placeChef(s, 0, 4.5, 1.5, 0);
    placeChef(s, 1, 6.5, 3.5, 0);
    runTo(s, 481);
    expect(body(s, 0)).toMatchObject({ x: 3.5, y: 1.5 });
    expect(body(s, 1)).toMatchObject({ x: 7.5, y: 3.5 });
  });

  it("leaves a knocked-out chef and a chef who left where they are", () => {
    const s = newMatch({ level: LEVEL_BALLOONS });
    runTo(s, 480);
    placeChef(s, 0, 4.5, 1.5, 0);
    placeChef(s, 1, 6.5, 3.5, 0);
    const [out, gone] = s.players;
    if (out === undefined || gone === undefined) throw new Error("no players");
    out.outUntilTick = 600;
    gone.present = false;
    runTo(s, 481);
    expect(out.body).toMatchObject({ x: 4.5, y: 1.5 });
    expect(gone.body).toMatchObject({ x: 6.5, y: 3.5 });
  });

  it("does not move a chef again on the ticks after", () => {
    const s = newMatch({ level: LEVEL_BALLOONS });
    runTo(s, 481);
    placeChef(s, 0, 4.5, 1.5, 0); // as the server never leaves one
    runTo(s, 482);
    expect(body(s, 0)).toMatchObject({ x: 4.5, y: 1.5 });
  });
});

describe("a plank that starts to turn under things", () => {
  const STOVE = 2;
  const PLATES = 3;

  it("destroys an ingredient, and leaves what lies on the basket", () => {
    const s = newMatch({ level: LEVEL_BALLOONS });
    runTo(s, 480);
    const lost = putOnFloor(s, 5, 1, ingredientInit("pork"));
    const bread = putOnFloor(s, 4, 3, ingredientInit("bread", "cooked"));
    const filling = putIn(s, bread.id, ingredientInit("pork", "cooked"));
    const kept = putOnFloor(s, 3, 1, ingredientInit("pork"));
    runTo(s, 481);
    for (const { id } of [lost, bread, filling]) expect(s.items.has(id)).toBe(false);
    expect(floorItemAt(s, 3, 1)?.id).toBe(kept.id);
    expect(s.pendingRespawns).toEqual([]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("sends the pot and a plate home after 3 s", () => {
    const s = newMatch({ level: LEVEL_BALLOONS });
    runTo(s, 480);
    const pot = stationItem(s, STOVE);
    if (pot === null) throw new Error("no pot");
    moveItem(s, pot.id, { kind: "onFloor", tx: 4, ty: 1 });
    stationOf(s, PLATES).clean -= 1;
    const clean = stationOf(s, PLATES).clean;
    putOnFloor(s, 5, 3, { kind: "container", def: "plate", home: PLATES });
    runTo(s, 481);
    expect(s.items.has(pot.id)).toBe(false);
    expect(s.pendingRespawns.map((r) => [r.def, r.homeStationId, r.atTick])).toEqual([
      ["pot", STOVE, 661],
      ["plate", PLATES, 661],
    ]);
    s.tick = 661;
    tickReturnsAndRespawns(s, []);
    expect(stationItem(s, STOVE)).toMatchObject({ def: "pot", home: STOVE });
    expect(stationOf(s, PLATES).clean).toBe(clean + 1);
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe("a throw that ends over a plank", () => {
  /** Chef 0 throws east from (1.5, 1.5) after tick `after`: 5 tiles, so it ends over (6,1). */
  function throwAfter(after: number): { s: MatchState; itemId: number } {
    const grid = [...LEVEL_BALLOONS.grid];
    grid[2] = "C...~~~...~"; // a counter in the basket of the throw, station 5
    const s = newMatch({ level: withLevel(LEVEL_BALLOONS, { grid }) });
    const extinguisher = stationItem(s, 1);
    if (extinguisher === null) throw new Error("no extinguisher");
    moveItem(s, extinguisher.id, { kind: "held", slot: 1 }); // its home, nearer, stays free for it
    runTicks(s, after);
    placeChef(s, 0, 1.5, 1.5, 0);
    const pork = give(s, 0, ingredientInit("pork"));
    feed(s, 0, { throw: true });
    runTicks(s, 45);
    return { s, itemId: pork.id };
  }

  it.each([
    ["rests in a joining direction", 200],
    ["turns", 481],
  ])("goes to the counter of its basket while the plank %s", (_name, after) => {
    const { s, itemId } = throwAfter(after);
    if (after === 481) expect(s.tick).toBeLessThan(529);
    expect(s.items.get(itemId)?.loc).toEqual({ kind: "onStation", stationId: 5 });
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe("predictEnvStep agrees with the server tick", () => {
  /**
   * From the server state at tick `from`, puts chef 0 at `start`, and runs both the server (queueInput
   * and tickMatch) and a predicted body (predictEnvStep and stepMovement) to tick `to`, walking `mx`.
   */
  function race(from: number, start: { x: number; y: number }, mx: number, to: number): ChefBody {
    const s = newMatch({ level: LEVEL_BALLOONS });
    runTicks(s, from);
    placeChef(s, 0, start.x, start.y, 0);
    placeChef(s, 1, 1.5, 3.5, 0); // out of the way: the chef push is not predicted
    const client = loadLevel(LEVEL_BALLOONS, 2);
    const snaps = envSnaps(s);
    const predicted: ChefBody = { ...body(s, 0) };
    for (let t = from + 1; t <= to; t++) {
      const msg: InputMsg = { seq: t, mx, my: 0, prep: false };
      queueInput(s, 0, msg);
      tickMatch(s, TICK_DT);
      predictEnvStep(client, snaps, t, predicted);
      stepMovement(predicted, toMoveInput(msg), client.world, TICK_DT);
      expect(predicted).toEqual(body(s, 0));
      expect(client.world.solid).toEqual(s.level.world.solid);
    }
    return predicted;
  }

  it("moves a chef at rest on the plank at 481 to the same place", () => {
    expect(race(470, { x: 5.6, y: 1.5 }, 0, 481)).toMatchObject({ x: 7.5, y: 1.5 });
  });

  it("agrees for a chef walking along a plank through two turns", () => {
    race(470, { x: 3.5, y: 1.5 }, 1, 1300);
    race(420, { x: 7.4, y: 1.5 }, -1, 1300);
  });
});
