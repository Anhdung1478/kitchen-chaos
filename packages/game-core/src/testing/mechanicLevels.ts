// One tiny level per mechanic of Milestone 12, for the tests of the loader, the wire form and the
// seams: rooms to walk in, not kitchens (their menus cannot be cooked). Never imported by non-test source.
import type { EnvMechanicDef, LevelDef } from "@kc/game-content";
import { LEVEL_OPEN, withLevel } from "./fixtures";

function room(id: string, grid: string[], environment: EnvMechanicDef[]): LevelDef {
  return withLevel(LEVEL_OPEN, {
    id,
    nameKey: `level.${id}`,
    grid,
    environment,
    durationSeconds: 60,
  });
}

/** Walkers cross row 2 from gate to gate. */
export const LEVEL_WALKERS: LevelDef = room(
  "fx-walkers",
  [
    "#######", // y 0
    "#1...2#", // y 1
    "H.....H", // y 2
    "#3...4#", // y 3
    "#######", // y 4
  ],
  [
    {
      id: "walkers",
      routes: [
        {
          path: [
            { x: 0, y: 2 },
            { x: 6, y: 2 },
          ],
          speed: 1.4,
          everySeconds: 7,
          offsetSeconds: 2,
          looks: ["shopper", "porter"],
        },
      ],
    },
  ],
);

/** A road with one lane along row 2. */
export const LEVEL_CARS: LevelDef = room(
  "fx-cars",
  [
    "#######", // y 0
    "#1...2#", // y 1
    "H:::::H", // y 2
    "#3...4#", // y 3
    "#######", // y 4
  ],
  [
    {
      id: "cars",
      lanes: [
        {
          axis: "x",
          at: 2,
          direction: 1,
          everySeconds: 10,
          offsetSeconds: 6,
          vehicle: "van",
        },
      ],
    },
  ],
);

/**
 * One plank with its pivot at (3,2): it joins to the east (6,2) and to the south (3,5), and points
 * into the sky to the north.
 */
export const LEVEL_PLANKS: LevelDef = room(
  "fx-planks",
  [
    "~~~~~~~~~", // y 0
    "~1.~~~.2~", // y 1
    "~..+++..~", // y 2
    "~3.+~~.4~", // y 3
    "~~~+~~~~~", // y 4
    "~~~.~~~~~", // y 5
    "~~~~~~~~~", // y 6
  ],
  [
    {
      id: "turning-planks",
      restSeconds: 5,
      planks: [{ pivot: { x: 3, y: 2 }, length: 3, directions: ["E", "S", "E", "N"] }],
    },
  ],
);

/** A volcano with one tile of lava and the extinguisher in the middle. */
export const LEVEL_ERUPTION: LevelDef = room(
  "fx-eruption",
  [
    "#######", // y 0
    "#1.~.2#", // y 1
    "#..X..#", // y 2
    "#3...4#", // y 3
    "#######", // y 4
  ],
  [{ id: "eruption", firstSeconds: 15, everySeconds: 36, embers: [1, 2, 3, 4] }],
);
