// The careful walk of the scripted chef over roads, planks and walkers' lines, and the longest wait.
import type { LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { tuning } from "../content";
import { walkersAt } from "../environment";
import { isWalkableTile, loadLevel } from "../level";
import { getPlayer, type MatchState } from "../match";
import { LEVEL_BALLOONS } from "./balloons";
import { useFixtureContent } from "./content";
import { createDriver, type Driver } from "./driver";
import { LEVEL_KITCHEN, LEVEL_WATER, withLevel } from "./fixtures";
import { forecastOf, longestWait, walkTicks } from "./forecast";
import { isWorkTile } from "./kitchenMap";
import { newMatch } from "./match";
import { LEVEL_CARS, LEVEL_ERUPTION, LEVEL_PLANKS, LEVEL_WALKERS } from "./mechanicLevels";
import { crossingsOf, findRoute, isOpen, wayTo } from "./routes";
import { startPlaying } from "./run";
import { LEVEL_STREET } from "./street";

useFixtureContent();

function playing(level: LevelDef): MatchState {
  const s = newMatch({ level, slots: [0] });
  startPlaying(s);
  return s;
}

function bodyOf(s: MatchState) {
  const p = getPlayer(s, 0);
  if (p === null) throw new Error("no chef");
  return p.body;
}

/** A careful chef that is watched every tick. */
function careful(s: MatchState, onTick: (s: MatchState) => void): Driver {
  return createDriver(s, { careful: true, onTick, checkInvariants: false });
}

const eventsOf = (d: Driver, e: string) => d.events.filter((x) => x.e === e);

describe("longestWait", () => {
  it.each([
    ["none", LEVEL_KITCHEN, 0],
    ["a gangplank: its retracted time", LEVEL_WATER, 480],
    ["an eruption: a floor fire", LEVEL_ERUPTION, 1800],
    // Two steps of 300 + 48 ticks from join to join, less the rest; the way over (4 tiles) and 18 ticks.
    ["turning planks", LEVEL_BALLOONS, 2 * 348 - 300 + walkTicks(4) + 18],
  ])("%s", (_name, def, wait) => {
    expect(longestWait(loadLevel(def, 1))).toBe(wait);
  });

  it("adds a little for every lane and route", () => {
    const wait = longestWait(loadLevel(LEVEL_STREET, 1));
    expect(wait).toBeGreaterThan(200);
    expect(wait).toBeLessThan(900);
  });
});

describe("crossings", () => {
  it("go straight over a road, both ways, and stop beside it", () => {
    const s = playing(LEVEL_CARS);
    const list = crossingsOf(s);
    expect(list).toHaveLength(10); // five columns, both ways
    expect(list[0]).toEqual({
      kind: "road",
      from: { x: 1, y: 1 },
      tiles: [{ x: 1, y: 2 }],
      to: { x: 1, y: 3 },
    });
  });

  it("follow a plank in every direction in which it joins", () => {
    const s = playing(LEVEL_PLANKS);
    const found = crossingsOf(s).map((c) => [c.from, c.to]);
    expect(found).toContainEqual([
      { x: 2, y: 2 },
      { x: 6, y: 2 },
    ]);
    expect(found).toContainEqual([
      { x: 2, y: 2 },
      { x: 3, y: 5 },
    ]);
    expect(found).toContainEqual([
      { x: 6, y: 2 },
      { x: 2, y: 2 },
    ]);
  });

  it("are open only when no car comes near before the chef is over, and half a second more", () => {
    const s = playing(LEVEL_CARS);
    const c = crossingsOf(s).find((x) => x.from.x === 3 && x.from.y === 1);
    if (c === undefined) throw new Error("no crossing");
    const need = walkTicks(2);
    // The van starts 360 ticks after play began, 2 tiles outside, and runs 7 tiles a second. Its box
    // (0.95 + 0.2) reaches column 3 after (3 + 2 - 1.15) / 7 s = 33 ticks and has left it at 58.
    const van = s.startsAtTick + 360;
    expect(isOpen(s, c, van + 33 - need - 30 - 6, need)).toBe(true);
    expect(isOpen(s, c, van + 33 - need - 30 + 6, need)).toBe(false);
    expect(isOpen(s, c, van + 45, need)).toBe(false);
    expect(isOpen(s, c, van + 58 + 6, need)).toBe(true);
  });
});

describe("the forecast of the planks", () => {
  it("knows a rest to the tick", () => {
    const s = playing(LEVEL_BALLOONS); // rests of 300 ticks, turns of 48
    const { plankRests } = forecastOf(s);
    const plank = s.level.planks[0]?.joins[0]?.[0];
    if (plank === undefined) throw new Error("no plank joins at the start");
    const from = s.startsAtTick;
    expect(plankRests(plank.x, plank.y, from, from + 299)).toBe(true);
    expect(plankRests(plank.x, plank.y, from, from + 300)).toBe(false);
    expect(plankRests(plank.x, plank.y, from + 299, from + 349)).toBe(false);
  });
});

describe("the careful walk", () => {
  it("crosses a road again and again without ever being hit or standing on it", () => {
    const s = playing(LEVEL_CARS);
    let onRoad = 0;
    const d = careful(s, () => {
      const b = bodyOf(s);
      onRoad = isWorkTile(s, Math.floor(b.x), Math.floor(b.y)) ? 0 : onRoad + 1;
      expect(onRoad).toBeLessThan(25);
    });
    let trips = 0;
    // Beside the entry, in the middle and at the far end, at every phase of the timetable.
    while (s.tick < s.endsAtTick - 300) {
      const x = 1 + (trips % 5);
      d.walkTo(0, x, trips % 2 === 0 ? 3 : 1);
      d.idle(trips % 7);
      trips += 1;
    }
    expect(trips).toBeGreaterThan(30);
    expect(eventsOf(d, "knockedOut")).toEqual([]);
    expect(d.navStats.longestHold).toBeGreaterThan(20);
  });

  it("the plain walk is hit by the same cars", () => {
    const s = playing(LEVEL_CARS);
    const d = createDriver(s, { checkInvariants: false });
    for (let trip = 0; s.tick < s.endsAtTick - 300; trip++) {
      if (getPlayer(s, 0)?.outUntilTick !== null) d.idle(125);
      try {
        d.walkTo(0, 1 + (trip % 5), trip % 2 === 0 ? 3 : 1, 120);
      } catch {
        // knocked out on the way
      }
    }
    expect(eventsOf(d, "knockedOut").length).toBeGreaterThan(0);
  });

  it("is never on a plank when it leaves, and waits for the one that joins", () => {
    const s = playing(LEVEL_BALLOONS);
    let push = 0;
    let { x, y } = bodyOf(s);
    const d = careful(s, () => {
      const b = bodyOf(s);
      push = Math.max(push, Math.abs(b.x - x) + Math.abs(b.y - y));
      ({ x, y } = b);
    });
    for (let trip = 0; s.tick < 6000; trip++) d.walkTo(0, trip % 2 === 0 ? 8 : 2, 2, 1200);
    expect(push).toBeLessThan(0.11);
    expect(d.navStats.longestHold).toBeGreaterThan(200);
    expect(d.navStats.longestHold).toBeLessThanOrEqual(longestWait(s.level));
  });

  it("takes the plank that comes first, though the other way is shorter", () => {
    // Plank A (row 1) rests in the first step, plank B (row 3) in the second.
    const [def] = LEVEL_BALLOONS.environment;
    if (def?.id !== "turning-planks") throw new Error("no planks");
    const [a, b] = def.planks;
    if (a === undefined || b === undefined) throw new Error("no planks");
    const level = withLevel(LEVEL_BALLOONS, {
      environment: [{ ...def, planks: [a, { ...b, directions: ["N", "W"] }] }],
    });
    const s = playing(level);
    const first = (from: { x: number; y: number }) =>
      findRoute(s, from, (gx, gy) => gx === 8 && gy === 3)?.find((l) => l.crossing !== null);
    expect(first({ x: 3, y: 3 })?.crossing?.from).toEqual({ x: 3, y: 1 });
    // So late in the first rest that nobody gets over any more: B is next.
    while (s.tick < s.startsAtTick + 270) createDriver(s).idle(1);
    const later = first({ x: 3, y: 1 });
    expect(later?.crossing?.from).toEqual({ x: 3, y: 3 });
    expect(later?.notBefore).toBeGreaterThanOrEqual(s.startsAtTick + 348);
  });

  it("lets walkers pass: it is never pushed, and never waits longer than one takes", () => {
    const s = playing(LEVEL_WALKERS);
    const env = s.env[0];
    if (env?.id !== "walkers") throw new Error("no walkers");
    const reach = tuning().chefRadius + tuning().walkerRadius;
    let nearest = Infinity;
    const d = careful(s, () => {
      const b = bodyOf(s);
      for (const w of walkersAt(s.level, env.def, s.tick - env.sinceTick)) {
        nearest = Math.min(nearest, Math.sqrt((b.x - w.x) ** 2 + (b.y - w.y) ** 2));
      }
    });
    let trips = 0;
    for (; s.tick < s.endsAtTick - 300; trips++)
      d.walkTo(0, 1 + (trips % 5), trips % 2 === 0 ? 3 : 1);
    expect(trips).toBeGreaterThan(30);
    expect(nearest).toBeLessThan(1.2); // they did meet
    expect(nearest).toBeGreaterThanOrEqual(reach - 1e-6);
    expect(d.navStats.longestHold).toBeLessThan(150);
  });
});

describe("floor fires", () => {
  const burn = (s: MatchState, tiles: [number, number][], landTick: number): void => {
    const env = s.env[0];
    if (env?.id !== "eruption") throw new Error("no eruption");
    env.phase = 2;
    env.embers = tiles.map(([x, y]) => ({ x, y, landTick }));
  };

  it("are known from the ember in the air on, and walked round", () => {
    const s = playing(LEVEL_ERUPTION); // the extinguisher's counter is at (3, 2), lava at (3, 1)
    burn(s, [[4, 2]], s.tick + 20);
    const f = forecastOf(s);
    expect(f.burnsFrom(4, 2)).toBe(s.tick + 20);
    expect(f.burnsFrom(2, 2)).toBe(Infinity);
    const route = findRoute(s, { x: 4, y: 3 }, (x, y) => x === 4 && y === 1);
    expect(route?.map((l) => l.to)).toEqual([
      { x: 5, y: 3 },
      { x: 5, y: 2 },
      { x: 5, y: 1 },
      { x: 4, y: 1 },
    ]);
    const d = createDriver(s, { careful: true });
    d.idle(20);
    expect(isWalkableTile(s.level, 4, 2)).toBe(false);
    expect(f.burnsFrom(4, 2)).toBe(0);
  });

  it("are unknown while the ember is too high for its shadow", () => {
    const s = playing(LEVEL_ERUPTION);
    const fall = 60 * tuning().emberFallSeconds;
    burn(s, [[4, 2]], s.tick + fall + 1);
    expect(forecastOf(s).burnsFrom(4, 2)).toBe(Infinity);
    createDriver(s).idle(1);
    expect(forecastOf(s).burnsFrom(4, 2)).toBe(s.tick + fall);
  });

  it("close a way: no route, but the way through the fire is known", () => {
    const s = playing(LEVEL_ERUPTION);
    burn(
      s,
      [
        [4, 3],
        [4, 2],
      ],
      s.tick + 1,
    );
    const goal = (x: number, y: number) => x === 1 && y === 1;
    const right = { x: 5, y: 2 };
    expect(wayTo(s, right, goal)).toBeNull();
    expect(findRoute(s, right, goal)).toBeNull();
    expect(wayTo(s, right, goal, true)?.some((t) => t.x === 4 && t.y === 3)).toBe(true);
  });
});
