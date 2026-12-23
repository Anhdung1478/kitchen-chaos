import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "crowded-pavement",
  nameKey: "level.crowded-pavement",
  theme: "busy-street",
  grid: [
    "#######H#######",
    "#CnvhUU.CpkluC#",
    "#.............#",
    "#..1.......2..#",
    "#f..CB...BC..G#",
    "H.............H",
    "#X..CC...CC..T#",
    "#..3.......4..#",
    "#.............#",
    "#CDKCCW.PCCOCC#",
    "#######H#######",
  ],
  crates: {
    n: "soup-bones",
    v: "rice-noodles",
    h: "chicken",
    p: "rice-paper",
    k: "pork",
    l: "lettuce",
    u: "cucumber",
    f: "beef",
  },
  menu: ["pho-beef", "pho-chicken", "rolls-pork", "rolls-veggie"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 44.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "pho-beef": 25,
        "pho-chicken": 25,
        "rolls-pork": 25,
        "rolls-veggie": 25,
      },
      deadlineMultiplier: 2.89,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 145, 255],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-beef": 25,
        "pho-chicken": 25,
        "rolls-pork": 25,
        "rolls-veggie": 25,
      },
      deadlineMultiplier: 2.2,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [115, 285, 510],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 15.5,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-beef": 29,
        "pho-chicken": 27,
        "rolls-pork": 23,
        "rolls-veggie": 21,
      },
      deadlineMultiplier: 1.94,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [180, 455, 780],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 4, y: 6, symbol: "U" }],
    },
    "4": {
      orderInterval: 11.5,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-beef": 33,
        "pho-chicken": 31,
        "rolls-pork": 19,
        "rolls-veggie": 17,
      },
      deadlineMultiplier: 1.84,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [145, 600, 1010],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 4, y: 6, symbol: "U" },
        { x: 10, y: 4, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "walkers",
      routes: [
        {
          path: [
            { x: 0, y: 5 },
            { x: 14, y: 5 },
          ],
          speed: 1.4,
          everySeconds: 8,
          offsetSeconds: 2,
          looks: ["shopper", "porter", "tourist"],
        },
        {
          path: [
            { x: 7, y: 10 },
            { x: 7, y: 0 },
          ],
          speed: 1.4,
          everySeconds: 8,
          offsetSeconds: 7.4,
          looks: ["porter", "tourist", "shopper"],
        },
      ],
    },
  ],
  testOnly: false,
};

export const CROWDED_PAVEMENT: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "crowded-pavement"'),
);
