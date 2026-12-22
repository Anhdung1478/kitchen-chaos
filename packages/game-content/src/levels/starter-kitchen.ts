import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "starter-kitchen",
  nameKey: "level.starter-kitchen",
  theme: "starter-kitchen",
  grid: [
    "##############",
    "#CbkuCOOCreCC#",
    "#C..........C#",
    "#c.1......2.U#",
    "#B...CCCC...F#",
    "#B...CCCC...G#",
    "#C.3......4.G#",
    "#T..........C#",
    "#CPCKCDCXCCCC#",
    "##############",
  ],
  crates: {
    b: "bread",
    k: "pork",
    u: "cucumber",
    c: "carrot",
    r: "rice",
    e: "egg",
  },
  menu: ["rice-egg", "rice-pork", "fried-rice-carrot", "banh-mi-egg", "banh-mi-pork-cucumber"],
  durationSeconds: 240,
  profiles: {
    "1": {
      orderInterval: 50,
      maxActiveOrders: 2,
      recipeWeights: {
        "rice-egg": 28,
        "rice-pork": 18,
        "fried-rice-carrot": 14,
        "banh-mi-egg": 27,
        "banh-mi-pork-cucumber": 13,
      },
      deadlineMultiplier: 2.8,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [35, 100, 195],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 20,
      maxActiveOrders: 3,
      recipeWeights: {
        "rice-egg": 24,
        "rice-pork": 20,
        "fried-rice-carrot": 17,
        "banh-mi-egg": 22,
        "banh-mi-pork-cucumber": 17,
      },
      deadlineMultiplier: 1.9,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [50, 200, 395],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 13,
      maxActiveOrders: 4,
      recipeWeights: {
        "rice-egg": 21,
        "rice-pork": 20,
        "fried-rice-carrot": 20,
        "banh-mi-egg": 20,
        "banh-mi-pork-cucumber": 19,
      },
      deadlineMultiplier: 1.8,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [85, 335, 640],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 5, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 10,
      maxActiveOrders: 5,
      recipeWeights: {
        "rice-egg": 18,
        "rice-pork": 20,
        "fried-rice-carrot": 22,
        "banh-mi-egg": 18,
        "banh-mi-pork-cucumber": 22,
      },
      deadlineMultiplier: 1.7,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [120, 470, 860],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 5, y: 4, symbol: "B" },
        { x: 8, y: 5, symbol: "G" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const STARTER_KITCHEN: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "starter-kitchen"'),
);
