// Each cost of a kitchen's mechanics, worked out by hand on a small level.
import type { EnvMechanicDef, LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { loadLevel } from "../../src/level";
import { useFixtureContent } from "../../src/testing/content";
import { LEVEL_KITCHEN, LEVEL_OPEN, withLevel } from "../../src/testing/fixtures";
import { mechanicLoss } from "./mechanics";
import { estimateLevel, stationLeg } from "./model";

useFixtureContent();

function room(grid: string[], environment: EnvMechanicDef[], durationSeconds = 100): LevelDef {
  return withLevel(LEVEL_OPEN, { grid, environment, durationSeconds });
}

const van = { axis: "x", direction: 1, offsetSeconds: 6, vehicle: "van" } as const;

describe("crossing a road", () => {
  const lanes = [
    { ...van, at: 2, everySeconds: 10 },
    { ...van, at: 3, everySeconds: 12 },
  ];

  it("costs a look and a wait for each lane", () => {
    const level = loadLevel(
      room(
        [
          "#C#C###", // y 0: stations 1 and 2
          "#1...2#", // y 1
          "H:::::H", // y 2: a car every 10 s
          "H:::::H", // y 3: a car every 12 s
          "#3...4#", // y 4
          "###C###", // y 5: station 3
        ],
        [{ id: "cars", lanes }],
      ),
      1,
    );
    // Along the pavement: no lane. Over the road: 0.3 + 1.44 / 20 and 0.3 + 1.44 / 24.
    expect(stationLeg(level, 1, 2)).toEqual({ steps: 2, wait: 0 });
    expect(stationLeg(level, 2, 3).steps).toBe(3);
    expect(stationLeg(level, 2, 3).wait).toBeCloseTo(0.372 + 0.36, 12);
    expect(stationLeg(level, 3, 2).wait).toBeCloseTo(0.732, 12);
  });

  it("never has a chef stand on the road to use a station", () => {
    const level = loadLevel(
      room(
        [
          "#######", // y 0
          "#1...2#", // y 1
          "H:::C#H", // y 2: station 1 at (4,2), between the road and (4,1)
          "#3..#4#", // y 3
          "##C####", // y 4: station 2
        ],
        [{ id: "cars", lanes: [{ ...van, at: 2, everySeconds: 10 }] }],
      ),
      1,
    );
    // From (2,3) to (4,1) over the lane, not the 2 steps to (3,2).
    expect(stationLeg(level, 2, 1).steps).toBe(4);
    expect(stationLeg(level, 2, 1).wait).toBeCloseTo(0.372, 12);
  });
});

describe("crossing a plank", () => {
  it("costs the closed times of its way, and no step from one direction to another", () => {
    const level = loadLevel(
      room(
        [
          "~C~~~~~C~", // y 0: stations 1 (left) and 2 (right)
          "~1.~~~.2~", // y 1
          "~..+++..~", // y 2: the plank to the east
          "~3.+~~.4~", // y 3: and to the south
          "~~~+~~~~~", // y 4
          "~~~.~~~~~", // y 5
          "~~~C~~~~~", // y 6: station 3 (bottom)
        ],
        [
          {
            id: "turning-planks",
            restSeconds: 5,
            planks: [{ pivot: { x: 3, y: 2 }, length: 3, directions: ["E", "S", "E", "N"] }],
          },
        ],
      ),
      1,
    );
    // A cycle is 4 x 5.8 = 23.2 s. East joins twice in it, closed 6.6 s each time; south once,
    // closed 18.2 s; north never.
    const east = (2 * 6.6 * 6.6) / (2 * 23.2);
    const south = (18.2 * 18.2) / (2 * 23.2);
    expect(stationLeg(level, 1, 2).steps).toBe(8);
    expect(stationLeg(level, 1, 2).wait).toBeCloseTo(east, 9);
    expect(stationLeg(level, 1, 3).steps).toBe(6);
    expect(stationLeg(level, 1, 3).wait).toBeCloseTo(south, 9);
    // From the right to the bottom: back to the left basket first, 10 steps instead of 8.
    expect(stationLeg(level, 2, 3).steps).toBe(10);
    expect(stationLeg(level, 2, 3).wait).toBeCloseTo(east + south, 9);
  });

  it("counts the wait at the nearer plank, also when two planks take turns", () => {
    const level = loadLevel(
      room(
        [
          "~C~~~~~C~", // y 0: stations 1 and 2
          "~1.+++.2~", // y 1: joins in the first rest
          "~..~~~..~", // y 2
          "~..~~~..~", // y 3
          "~3.+++.4~", // y 4: joins in the second rest
          "~~~~~~~~~", // y 5
        ],
        [
          {
            id: "turning-planks",
            restSeconds: 7,
            planks: [
              { pivot: { x: 3, y: 1 }, length: 3, directions: ["E", "S"] },
              { pivot: { x: 5, y: 4 }, length: 3, directions: ["N", "W"] },
            ],
          },
        ],
      ),
      1,
    );
    // A cycle is 15.6 s; each plank joins for 7 s of it.
    expect(stationLeg(level, 1, 2).steps).toBe(6);
    expect(stationLeg(level, 1, 2).wait).toBeCloseTo((8.6 * 8.6) / (2 * 15.6), 9);
  });
});

describe("mechanicLoss", () => {
  const grid = LEVEL_OPEN.grid as string[];

  it("is nothing in a still kitchen and with a gangplank", () => {
    expect(mechanicLoss(room(grid, []), 4)).toBe(0);
    const gangplank = { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8 } as const;
    expect(mechanicLoss(room(grid, [{ ...gangplank, startsExtended: true }]), 4)).toBe(0);
  });

  it("walkers take 2 % of every chef's time, however many routes there are", () => {
    const route = {
      path: [
        { x: 0, y: 1 },
        { x: 6, y: 1 },
      ],
      speed: 1.4,
      everySeconds: 7,
      offsetSeconds: 2,
      looks: ["shopper" as const],
    };
    // 0.02 x 3 chefs x 100 s.
    const walkers = { id: "walkers" as const, routes: [route, route] };
    expect(mechanicLoss(room(grid, [walkers]), 3)).toBeCloseTo(6, 12);
  });

  it("one car in ten knocks a chef out for 5 s", () => {
    const lanes = [
      { ...van, at: 2, everySeconds: 10 },
      { ...van, at: 3, everySeconds: 12, offsetSeconds: 9 },
    ];
    // In 60 s: cars at 6, 16, 26, 36, 46, 56 and at 9, 21, 33, 45, 57; 11 x 0.1 x 5 s.
    for (const players of [1, 4] as const) {
      expect(mechanicLoss(room(grid, [{ id: "cars", lanes }], 60), players)).toBeCloseTo(5.5, 12);
    }
  });

  it("an eruption takes 4 s and 1.2 s for each ember of the player count", () => {
    const eruption: EnvMechanicDef = {
      id: "eruption",
      firstSeconds: 15,
      everySeconds: 36,
      embers: [1, 2, 3, 4],
    };
    // At 15, 51 and 87 s; the last one is left out when 87 + 10 s is past the end.
    expect(mechanicLoss(room(grid, [eruption], 97), 2)).toBeCloseTo(3 * (4 + 2 * 1.2), 12);
    expect(mechanicLoss(room(grid, [eruption], 96), 2)).toBeCloseTo(2 * (4 + 2 * 1.2), 12);
    expect(mechanicLoss(room(grid, [eruption], 97), 4)).toBeCloseTo(3 * (4 + 4 * 1.2), 12);
    expect(mechanicLoss(room(grid, [eruption], 20), 1)).toBe(0);
  });

  it("is shared out over the scheduled orders and added to the work of each", () => {
    const eruption: EnvMechanicDef = {
      id: "eruption",
      firstSeconds: 30,
      everySeconds: 50,
      embers: [1, 5, 5, 5],
    };
    const still = estimateLevel(LEVEL_KITCHEN, 2);
    const shaken = estimateLevel(withLevel(LEVEL_KITCHEN, { environment: [eruption] }), 2);
    // 240 s: eruptions at 30, 80, 130, 180 and 230 (just in time), 5 x 10 s over 12 orders.
    expect(shaken.labourSeconds - still.labourSeconds).toBeCloseTo(50 / 12, 9);
    expect(shaken.load - still.load).toBeCloseTo(50 / (2 * 240), 9);
  });
});
