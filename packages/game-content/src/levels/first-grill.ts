import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "first-grill",
  nameKey: "level.first-grill",
  theme: "starter-kitchen",
  grid: [
    "############",
    "#CbkuCOOCPC#",
    "#C........C#",
    "#B.1....2.K#",
    "#B..GCCG..D#",
    "#C.3....4.C#",
    "#C........T#",
    "#CCCCXCCCCC#",
    "############",
  ],
  crates: {
    b: "bread",
    k: "pork",
    u: "cucumber",
  },
  menu: ["banh-mi-pork", "banh-mi-pork-cucumber"],
  durationSeconds: 180,
  profiles: {
    "1": {
      orderInterval: 50,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi-pork": 70,
        "banh-mi-pork-cucumber": 30,
      },
      deadlineMultiplier: 2.9,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [40, 130, 215],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 20,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork": 60,
        "banh-mi-pork-cucumber": 40,
      },
      deadlineMultiplier: 2.2,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [70, 270, 445],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 16,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork": 55,
        "banh-mi-pork-cucumber": 45,
      },
      deadlineMultiplier: 2.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [95, 385, 630],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 1, y: 5, symbol: "G" }],
    },
    "4": {
      orderInterval: 13,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi-pork": 50,
        "banh-mi-pork-cucumber": 50,
      },
      deadlineMultiplier: 2.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [90, 475, 760],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 1, y: 5, symbol: "G" },
        { x: 4, y: 7, symbol: "G" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const FIRST_GRILL: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "first-grill"'),
);
