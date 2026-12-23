import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "hot-stones",
  nameKey: "level.hot-stones",
  theme: "volcano-rim",
  grid: [
    "#################",
    "#CnvfjhCBBCpslkC#",
    "#...............#",
    "#.1...........2.#",
    "#..~~..CXC..~~..#",
    "#..~~.......~~..#",
    "#..~~..CCC..~~..#",
    "#.3...........4.#",
    "#...............#",
    "#CUUUMCGCWPCOKDT#",
    "#################",
  ],
  crates: {
    n: "soup-bones",
    v: "rice-noodles",
    f: "beef",
    j: "herbs",
    h: "chicken",
    p: "rice-paper",
    s: "shrimp",
    l: "lettuce",
    k: "pork",
  },
  menu: ["pho-bo", "pho-chicken-herbs", "spring-rolls", "rolls-pork-noodles"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 59.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "spring-rolls": 25,
        "rolls-pork-noodles": 25,
      },
      deadlineMultiplier: 3.06,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [60, 110, 210],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 27,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "spring-rolls": 25,
        "rolls-pork-noodles": 25,
      },
      deadlineMultiplier: 2.12,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 260, 465],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 15.25,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "spring-rolls": 25,
        "rolls-pork-noodles": 25,
      },
      deadlineMultiplier: 1.78,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [180, 445, 770],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 6, y: 9, symbol: "U" }],
    },
    "4": {
      orderInterval: 11.75,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "spring-rolls": 25,
        "rolls-pork-noodles": 25,
      },
      deadlineMultiplier: 1.66,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [250, 630, 1075],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 6, y: 9, symbol: "U" },
        { x: 7, y: 6, symbol: "B" },
      ],
    },
  },
  environment: [{ id: "eruption", firstSeconds: 24, everySeconds: 44, embers: [3, 4, 5, 6] }],
  testOnly: false,
};

export const HOT_STONES: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "hot-stones"'),
);
