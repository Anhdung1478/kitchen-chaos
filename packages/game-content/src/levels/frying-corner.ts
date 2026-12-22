import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "frying-corner",
  nameKey: "level.frying-corner",
  theme: "starter-kitchen",
  grid: [
    "############",
    "#CbkCOOCPCC#",
    "#l........e#",
    "#u.1....2.F#",
    "#B...GC...C#",
    "#B.3.CG.4.C#",
    "#C........T#",
    "#CCXCCCDKCC#",
    "############",
  ],
  crates: {
    b: "bread",
    k: "pork",
    l: "lettuce",
    u: "cucumber",
    e: "egg",
  },
  menu: ["banh-mi-egg", "banh-mi-pork-lettuce", "banh-mi-veggie", "banh-mi-egg-cucumber"],
  durationSeconds: 210,
  profiles: {
    "1": {
      orderInterval: 50,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi-egg": 40,
        "banh-mi-pork-lettuce": 15,
        "banh-mi-veggie": 20,
        "banh-mi-egg-cucumber": 25,
      },
      deadlineMultiplier: 2.9,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [40, 130, 240],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 20,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-egg": 30,
        "banh-mi-pork-lettuce": 20,
        "banh-mi-veggie": 25,
        "banh-mi-egg-cucumber": 25,
      },
      deadlineMultiplier: 2.1,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [75, 295, 505],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 13,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi-egg": 25,
        "banh-mi-pork-lettuce": 25,
        "banh-mi-veggie": 25,
        "banh-mi-egg-cucumber": 25,
      },
      deadlineMultiplier: 1.9,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 440, 760],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 10, y: 4, symbol: "F" }],
    },
    "4": {
      orderInterval: 10,
      maxActiveOrders: 5,
      recipeWeights: {
        "banh-mi-egg": 20,
        "banh-mi-pork-lettuce": 30,
        "banh-mi-veggie": 25,
        "banh-mi-egg-cucumber": 25,
      },
      deadlineMultiplier: 1.8,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [145, 590, 970],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 10, y: 4, symbol: "F" },
        { x: 1, y: 6, symbol: "G" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const FRYING_CORNER: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "frying-corner"'),
);
