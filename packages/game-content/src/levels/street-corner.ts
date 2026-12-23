import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "street-corner",
  nameKey: "level.street-corner",
  theme: "busy-street",
  grid: [
    "###############",
    "#CukCGGCBBlbcC#",
    "#.............#",
    "#e.1.......2.X#",
    "H.............H",
    "#F.3.......4.T#",
    "#.............#",
    "#CDKCPCCOCCCCC#",
    "###############",
  ],
  crates: {
    b: "bread",
    k: "pork",
    l: "lettuce",
    u: "cucumber",
    e: "egg",
    c: "carrot",
  },
  menu: ["banh-mi-pork-lettuce", "banh-mi-pork-cucumber", "banh-mi-egg-cucumber", "banh-mi"],
  durationSeconds: 240,
  profiles: {
    "1": {
      orderInterval: 47.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi-pork-lettuce": 25,
        "banh-mi-pork-cucumber": 25,
        "banh-mi-egg-cucumber": 25,
        "banh-mi": 25,
      },
      deadlineMultiplier: 2.57,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [50, 130, 235],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 26.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork-lettuce": 25,
        "banh-mi-pork-cucumber": 25,
        "banh-mi-egg-cucumber": 25,
        "banh-mi": 25,
      },
      deadlineMultiplier: 1.98,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [120, 295, 490],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 16,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi-pork-lettuce": 25,
        "banh-mi-pork-cucumber": 25,
        "banh-mi-egg-cucumber": 25,
        "banh-mi": 25,
      },
      deadlineMultiplier: 1.77,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [155, 460, 740],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 7, y: 1, symbol: "G" }],
    },
    "4": {
      orderInterval: 12,
      maxActiveOrders: 5,
      recipeWeights: {
        "banh-mi-pork-lettuce": 21,
        "banh-mi-pork-cucumber": 22,
        "banh-mi-egg-cucumber": 23,
        "banh-mi": 34,
      },
      deadlineMultiplier: 1.65,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [150, 670, 1025],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 7, y: 1, symbol: "G" },
        { x: 4, y: 1, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "walkers",
      routes: [
        {
          path: [
            { x: 0, y: 4 },
            { x: 14, y: 4 },
          ],
          speed: 1.4,
          everySeconds: 7,
          offsetSeconds: 2,
          looks: ["shopper", "porter", "tourist"],
        },
      ],
    },
  ],
  testOnly: false,
};

export const STREET_CORNER: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "street-corner"'),
);
