// A full kitchen on both sides of a two-lane road, with people walking through it, for the tests and
// the fuzz of the walkers and the cars. Never imported by non-test source.
import type { DifficultyProfile, EnvMechanicDef, LevelDef } from "@kc/game-content";
import { afterMoveStep, initEnvironment, walkersAt } from "../environment";
import { isWalkableTile, loadLevel } from "../level";
import { resolveTileCollision, stepMovement, TICK_DT, type ChefBody } from "../physics";
import { createRng } from "../rng";
import { LEVEL_KITCHEN, withLevel } from "./fixtures";

const PROFILES = LEVEL_KITCHEN.profiles;

/** The fixture kitchen's profile, with the extra stations of this map. */
function withExtra(
  p: DifficultyProfile,
  extraStations: DifficultyProfile["extraStations"],
): DifficultyProfile {
  return { ...p, extraStations };
}

const ENVIRONMENT: EnvMechanicDef[] = [
  {
    id: "walkers",
    routes: [
      {
        // Along row 3, then down column 9 and over the road.
        path: [
          { x: 0, y: 3 },
          { x: 9, y: 3 },
          { x: 9, y: 12 },
        ],
        speed: 1.4,
        everySeconds: 5,
        offsetSeconds: 2,
        looks: ["shopper", "porter", "tourist"],
      },
      {
        // Along the pavement beside the road.
        path: [
          { x: 11, y: 8 },
          { x: 0, y: 8 },
        ],
        speed: 1.4,
        everySeconds: 6,
        offsetSeconds: 4,
        looks: ["porter"],
      },
    ],
  },
  {
    id: "cars",
    lanes: [
      { axis: "x", at: 6, direction: 1, everySeconds: 8, offsetSeconds: 6, vehicle: "van" },
      { axis: "x", at: 7, direction: -1, everySeconds: 8, offsetSeconds: 10, vehicle: "scooter" },
    ],
  },
];

/**
 * Stations as in LEVEL_KITCHEN, with counters in the gaps. The road is rows 6 and 7, with a
 * pavement in row 8. Spawns (1,2), (10,2), (1,10), (10,10).
 */
export const LEVEL_STREET: LevelDef = withLevel(LEVEL_KITCHEN, {
  id: "fx-street",
  nameKey: "level.fx-street",
  grid: [
    "############", // y 0
    "#recokOPWCC#", // y 1
    "#1........2#", // y 2
    "H..........#", // y 3
    "#B..CC....U#", // y 4
    "#B........F#", // y 5
    "H::::::::::H", // y 6
    "H::::::::::H", // y 7
    "H..........H", // y 8
    "#G........M#", // y 9
    "#3........4#", // y 10
    "#CKDTXbuS.C#", // y 11
    "#########H##", // y 12
  ],
  profiles: {
    "1": PROFILES["1"],
    "2": PROFILES["2"],
    "3": withExtra(PROFILES["3"], [{ x: 4, y: 4, symbol: "B" }]),
    "4": withExtra(PROFILES["4"], [
      { x: 4, y: 4, symbol: "B" },
      { x: 5, y: 4, symbol: "G" },
    ]),
  },
  environment: ENVIRONMENT,
});

/** What pushedOntoRoad saw. */
export interface RoadPushes {
  cases: number;
  /** Cases in which a walker really moved the chef. */
  pushed: number;
  /** One line per case in which the chef's centre came onto a road tile. */
  onRoad: string[];
}

/**
 * Random chefs off the road and near a walker, who stand still or walk along the road's direction for
 * two seconds: no push may ever bring one onto the road (milestone-12.md §B9, 2).
 */
export function pushedOntoRoad(def: LevelDef, cases: number, seed: number): RoadPushes {
  const level = loadLevel(def, 1);
  const envs = initEnvironment(level, 0);
  const walking = def.environment.find((m) => m.id === "walkers");
  const driving = def.environment.find((m) => m.id === "cars");
  if (walking === undefined || driving === undefined) throw new Error("no walkers or no cars");
  const axis = driving.lanes[0]?.axis;
  const isRoad = (b: ChefBody): boolean =>
    level.tiles[Math.floor(b.y) * level.width + Math.floor(b.x)] === "road";
  const rng = createRng(seed);
  const result: RoadPushes = { cases: 0, pushed: 0, onRoad: [] };
  for (let tries = 0; result.cases < cases && tries < cases * 50; tries++) {
    const start = rng.int(def.durationSeconds * 60);
    const people = walkersAt(level, walking, start);
    const near = people[rng.int(Math.max(1, people.length))];
    if (near === undefined) continue;
    const body: ChefBody = {
      x: near.x + rng.next() * 4 - 2,
      y: near.y + rng.next() * 4 - 2,
      vx: 0,
      vy: 0,
      facing: 0,
      dashTicks: 0,
      dashCooldownTicks: 0,
    };
    if (!isWalkableTile(level, Math.floor(body.x), Math.floor(body.y)) || isRoad(body)) continue;
    resolveTileCollision(body, level.world);
    if (isRoad(body)) continue;
    result.cases += 1;
    const along = rng.int(3) - 1;
    const move = { mx: axis === "x" ? along : 0, my: axis === "y" ? along : 0, dash: false };
    const from = `(${body.x}, ${body.y}) at ${start}, walking ${along}`;
    let pushed = false;
    for (let i = 0; i < 120; i++) {
      const before = { x: body.x, y: body.y };
      stepMovement(body, move, level.world, TICK_DT);
      const moved = { x: body.x, y: body.y };
      afterMoveStep(level, envs, start + i, before, body);
      if (moved.x !== body.x || moved.y !== body.y) pushed = true;
      if (!isRoad(body)) continue;
      result.onRoad.push(`${from}: on the road at (${body.x}, ${body.y}) after ${i} ticks`);
      break;
    }
    if (pushed) result.pushed += 1;
  }
  return result;
}
