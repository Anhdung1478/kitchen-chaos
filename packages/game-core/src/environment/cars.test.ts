// The cars: where they are, when the sign blinks, and whom they hit (milestone-12.md §B3). Expected
// places are worked out by hand: 7 tiles per second, from 2 tiles outside to 2 tiles outside.
import type { CarLane, CarsDef, LevelDef } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { loadLevel } from "../level";
import { getPlayer, removePlayer, type MatchState } from "../match";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { newMatch, placeChef } from "../testing/match";
import { LEVEL_CARS } from "../testing/mechanicLevels";
import { startPlaying } from "../testing/run";
import { carsAt, carWarnings, hitByCars } from "./cars";

useFixtureContent();

const VAN: CarLane = {
  axis: "x",
  at: 2,
  direction: 1,
  everySeconds: 10,
  offsetSeconds: 6,
  vehicle: "van",
};
const SCOOTER: CarLane = {
  axis: "y",
  at: 4,
  direction: -1,
  everySeconds: 5,
  offsetSeconds: 5.3,
  vehicle: "scooter",
};
const def = (...lanes: CarLane[]): CarsDef => ({ id: "cars", lanes });
const LEVEL = loadLevel(LEVEL_CARS, 2); // 7 × 5 tiles

describe("carsAt", () => {
  it("drives from 2 tiles outside one end to 2 tiles outside the other", () => {
    const at = (t: number) => carsAt(LEVEL, def(VAN), t);
    const van = { lane: 0, n: 0, y: 2.5, direction: 1, vehicle: "van" };
    expect(at(0)).toEqual([]);
    expect(at(359)).toEqual([]);
    expect(at(360)).toEqual([{ ...van, x: -2 }]);
    expect(at(390)).toEqual([{ ...van, x: 1.5 }]);
    // 7 + 4 tiles take 94.3 ticks.
    expect(at(454)[0]?.x).toBeCloseTo(-2 + (94 * 7) / 60, 9);
    expect(at(455)).toEqual([]);
    expect(at(959)).toEqual([]);
    expect(at(960)).toEqual([{ ...van, n: 1, x: -2 }]);
  });

  it("drives the other way, and along y", () => {
    const at = (t: number) => carsAt(LEVEL, def(SCOOTER), t);
    const scooter = { lane: 0, n: 0, x: 4.5, direction: -1, vehicle: "scooter" };
    expect(at(317)).toEqual([]);
    expect(at(318)).toEqual([{ ...scooter, y: 7 }]);
    expect(at(348)).toEqual([{ ...scooter, y: 3.5 }]);
    expect(at(395)[0]?.y).toBeCloseTo(7 - (77 * 7) / 60, 9); // 9 tiles take 77.1 ticks
    expect(at(396)).toEqual([]);
  });

  it("goes by lane, then by number, also when two cars share a lane", () => {
    const busy = { ...VAN, everySeconds: 1 };
    const got = carsAt(LEVEL, def(SCOOTER, busy), 425);
    expect(got.map((c) => [c.lane, c.n])).toEqual([
      [1, 0],
      [1, 1],
    ]);
    const both = carsAt(LEVEL, def(SCOOTER, busy), 380);
    expect(both.map((c) => [c.lane, c.n])).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });
});

describe("carWarnings", () => {
  it("is on in the 120 ticks before each car, per lane", () => {
    const lanes = def(VAN, SCOOTER);
    const on: number[][] = [[], []];
    for (let t = 0; t < 1000; t++) {
      carWarnings(LEVEL, lanes, t).forEach((w, lane) => {
        if (w) on[lane]?.push(t);
      });
    }
    const range = (from: number): number[] => Array.from({ length: 120 }, (_, i) => from + i);
    expect(on[0]).toEqual([...range(240), ...range(840)]);
    expect(on[1]).toEqual([...range(198), ...range(498), ...range(798)]);
  });

  it("stays on when the cars come closer together than the warning is long", () => {
    const busy = def({ ...VAN, everySeconds: 1 });
    for (let t = 240; t < 600; t++) expect(carWarnings(LEVEL, busy, t)).toEqual([true]);
  });
});

describe("hitByCars", () => {
  /** The state when the van's centre is at (1.5, 2.5), unless another tick is given: its box reaches 1.15 along x and 0.65 across. */
  function vanAt(level: LevelDef = LEVEL_CARS, ticksSinceStart = 390): MatchState {
    const s = newMatch({ level });
    startPlaying(s);
    s.tick = s.startsAtTick + ticksSinceStart;
    return s;
  }
  function hit(s: MatchState): number[] {
    const events: GameEvent[] = [];
    hitByCars(s, events);
    return events.flatMap((e) => (e.e === "knockedOut" ? [e.slot] : []));
  }

  it.each([
    ["the front", 4.39, 2.5, 4.41, 2.5],
    ["the back", 2.11, 2.5, 2.09, 2.5],
    ["the near side, on the next lane,", 3.25, 3.14, 3.25, 3.16],
    ["the far side, on the next lane,", 3.25, 1.86, 3.25, 1.84],
    ["a corner", 4.39, 3.14, 4.41, 3.16],
  ])("hits at %s of the box, and not just outside it", (_name, x, y, missX, missY) => {
    const s = vanAt(WIDE, 405); // its centre is at (3.25, 2.5)
    placeChef(s, 0, x, y, 0);
    placeChef(s, 1, 5.5, 1.5, 0);
    expect(hit(s)).toEqual([0]);
    const missed = vanAt(WIDE, 405);
    placeChef(missed, 0, missX, missY, 0);
    placeChef(missed, 1, 5.5, 1.5, 0);
    expect(hit(missed)).toEqual([]);
  });

  it("takes the box along y for a lane along y", () => {
    // The scooter's centre at (4.5, 3.5): 0.85 along y, 0.55 across.
    const at = (x: number, y: number): number[] => {
      const s = newMatch({ level: DOWN });
      startPlaying(s);
      s.tick = s.startsAtTick + 348;
      placeChef(s, 0, x, y, 0);
      return hit(s);
    };
    expect(at(4.5, 2.66)).toEqual([0]);
    expect(at(4.5, 2.64)).toEqual([]);
    expect(at(5.04, 3.5)).toEqual([0]); // column 5 is road too
    expect(at(5.06, 3.5)).toEqual([]);
    expect(at(3.96, 3.5)).toEqual([]); // column 3 is pavement
  });

  it.each([
    ["van", 0.65],
    ["scooter", 0.55],
  ] as const)(
    "never hits on the pavement beside a passing %s, but as far away on the road",
    (vehicle, reach) => {
      // The lane is row 2 of a road of rows 1 and 2; row 3 is the pavement, from y 3 on.
      const level = withLevel(LEVEL_CARS, {
        id: "fx-cars-edge",
        grid: ["#######", "H:::::H", "H:::::H", "#1...2#", "#3...4#", "#######"],
        environment: [def({ ...VAN, vehicle })],
      });
      for (let away = 0.505; away < 1.2; away += 0.01) {
        const pavement = vanAt(level);
        placeChef(pavement, 0, 1.5, 2.5 + away, 0);
        placeChef(pavement, 1, 5.5, 4.5, 0);
        expect(hit(pavement), `${away} away, on the pavement`).toEqual([]);
        const road = vanAt(level);
        placeChef(road, 0, 1.5, 2.5 - away, 0);
        placeChef(road, 1, 5.5, 4.5, 0);
        expect(hit(road), `${away} away, on the road`).toEqual(away < reach ? [0] : []);
      }
    },
  );

  it("hits two chefs in slot order, and nobody who is out or gone", () => {
    const s = vanAt();
    placeChef(s, 1, 1.4, 2.5, 0);
    placeChef(s, 0, 1.6, 2.5, 0);
    expect(hit(s)).toEqual([0, 1]);

    const again = vanAt();
    for (const slot of [0, 1] as const) placeChef(again, slot, 1.5, 2.5, 0);
    const p = getPlayer(again, 0);
    if (p === null) throw new Error("no player");
    p.outUntilTick = again.tick + 5;
    removePlayer(again, 1);
    expect(hit(again)).toEqual([]);
    expect(p.outUntilTick).toBe(again.tick + 5);
  });

  it("does nothing in a stage without cars", () => {
    const s = newMatch({ level: LEVEL_OPEN });
    startPlaying(s);
    expect(hit(s)).toEqual([]);
  });
});

/** LEVEL_CARS with road on both sides of the lane, so that the whole box of the van is over road. */
const WIDE: LevelDef = withLevel(LEVEL_CARS, {
  id: "fx-cars-wide",
  grid: [
    "#######", // y 0
    "H:::::H", // y 1
    "H:::::H", // y 2
    "H:::::H", // y 3
    "#1234.#", // y 4
    "#######", // y 5
  ],
});

/** The lane along column 4, driven upwards by a scooter; column 5 is road as well. */
const DOWN: LevelDef = withLevel(LEVEL_CARS, {
  id: "fx-cars-y",
  grid: [
    "####HH##", // y 0
    "#1..::2#", // y 1
    "#...::.#", // y 2
    "#3..::4#", // y 3
    "####HH##", // y 4
  ],
  environment: [def(SCOOTER)],
});
