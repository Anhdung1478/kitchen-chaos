import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "busy-stalls",
  nameKey: "level.busy-stalls",
  theme: "night-market",
  grid: [
    "#################",
    "######PWOOC######",
    "#####D.....T#####",
    "#CbkCK.1.2.XpsCC#",
    "#G.............M#",
    "#G.....CCC.....M#",
    "#u.............l#",
    "#CcBCU.3.4.UCBBC#",
    "#####C.....B#####",
    "######nvCfh######",
    "#################",
  ],
  crates: {
    b: "bread",
    k: "pork",
    u: "cucumber",
    c: "carrot",
    f: "beef",
    h: "herbs",
    n: "soup-bones",
    v: "rice-noodles",
    p: "rice-paper",
    s: "shrimp",
    l: "lettuce",
  },
  menu: ["pho-beef", "pho-bo", "rolls-shrimp-lettuce", "banh-mi"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 40,
      maxActiveOrders: 2,
      recipeWeights: { "pho-beef": 30, "pho-bo": 15, "rolls-shrimp-lettuce": 35, "banh-mi": 20 },
      deadlineMultiplier: 1.95,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 160, 275],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 19,
      maxActiveOrders: 3,
      recipeWeights: { "pho-beef": 27, "pho-bo": 21, "rolls-shrimp-lettuce": 28, "banh-mi": 24 },
      deadlineMultiplier: 1.4,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 335, 595],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 12,
      maxActiveOrders: 4,
      recipeWeights: { "pho-beef": 24, "pho-bo": 25, "rolls-shrimp-lettuce": 24, "banh-mi": 27 },
      deadlineMultiplier: 1.3,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [135, 515, 925],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 4, y: 3, symbol: "B" }],
    },
    "4": {
      orderInterval: 9,
      maxActiveOrders: 5,
      recipeWeights: { "pho-beef": 22, "pho-bo": 29, "rolls-shrimp-lettuce": 21, "banh-mi": 28 },
      deadlineMultiplier: 1.2,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [115, 695, 1230],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 4, y: 3, symbol: "B" },
        { x: 5, y: 8, symbol: "U" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const BUSY_STALLS: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "busy-stalls"'),
);
