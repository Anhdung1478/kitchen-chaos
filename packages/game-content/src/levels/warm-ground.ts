import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "warm-ground",
  nameKey: "level.warm-ground",
  theme: "volcano-rim",
  grid: [
    "###############",
    "#CrkbCGGCBBulC#",
    "#.............#",
    "#.1..CCXCC..2.#",
    "#.............#",
    "#~~.........~~#",
    "#.3.........4.#",
    "#.............#",
    "#CUUCPCOCDKTFe#",
    "###############",
  ],
  crates: {
    r: "rice",
    k: "pork",
    b: "bread",
    u: "cucumber",
    l: "lettuce",
    e: "egg",
  },
  menu: ["rice-pork-cucumber", "banh-mi-pork-cucumber", "banh-mi-pork-lettuce", "rice-pork-egg"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 53.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "rice-pork-cucumber": 25,
        "banh-mi-pork-cucumber": 25,
        "banh-mi-pork-lettuce": 25,
        "rice-pork-egg": 25,
      },
      deadlineMultiplier: 3,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 135, 240],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 26.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "rice-pork-cucumber": 24,
        "banh-mi-pork-cucumber": 22,
        "banh-mi-pork-lettuce": 22,
        "rice-pork-egg": 32,
      },
      deadlineMultiplier: 2.16,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 275, 490],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 16.25,
      maxActiveOrders: 4,
      recipeWeights: {
        "rice-pork-cucumber": 22,
        "banh-mi-pork-cucumber": 19,
        "banh-mi-pork-lettuce": 19,
        "rice-pork-egg": 40,
      },
      deadlineMultiplier: 1.98,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [185, 460, 760],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 8, y: 1, symbol: "G" }],
    },
    "4": {
      orderInterval: 12.75,
      maxActiveOrders: 5,
      recipeWeights: {
        "rice-pork-cucumber": 18,
        "banh-mi-pork-cucumber": 15,
        "banh-mi-pork-lettuce": 16,
        "rice-pork-egg": 51,
      },
      deadlineMultiplier: 1.9,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [225, 615, 1000],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 8, y: 1, symbol: "G" },
        { x: 4, y: 8, symbol: "U" },
      ],
    },
  },
  environment: [{ id: "eruption", firstSeconds: 30, everySeconds: 50, embers: [2, 2, 3, 4] }],
  testOnly: false,
};

export const WARM_GROUND: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "warm-ground"'),
);
