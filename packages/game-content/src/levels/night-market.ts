import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "night-market",
  nameKey: "level.night-market",
  theme: "night-market",
  grid: [
    "################",
    "#CbkucCOOCfhnvC#",
    "#1............2#",
    "#C.BBGG..UUMM.C#",
    "#p............l#",
    "#s.CCCC..CCCC.C#",
    "#C.3........4.C#",
    "#K.CC..CC..BB.T#",
    "#D............W#",
    "#CPCCXCCCCCCCCC#",
    "################",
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
  menu: [
    "pho-beef",
    "pho-bo",
    "banh-mi-pork-lettuce",
    "banh-mi",
    "rolls-shrimp-lettuce",
    "spring-rolls",
  ],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 38,
      maxActiveOrders: 2,
      recipeWeights: {
        "pho-beef": 22,
        "pho-bo": 10,
        "banh-mi-pork-lettuce": 23,
        "banh-mi": 10,
        "rolls-shrimp-lettuce": 25,
        "spring-rolls": 10,
      },
      deadlineMultiplier: 1.6,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [95, 160, 305],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 24,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-beef": 18,
        "pho-bo": 15,
        "banh-mi-pork-lettuce": 18,
        "banh-mi": 15,
        "rolls-shrimp-lettuce": 19,
        "spring-rolls": 15,
      },
      deadlineMultiplier: 1.1,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [200, 330, 565],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "3": {
      orderInterval: 20,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-beef": 14,
        "pho-bo": 20,
        "banh-mi-pork-lettuce": 13,
        "banh-mi": 20,
        "rolls-shrimp-lettuce": 13,
        "spring-rolls": 20,
      },
      deadlineMultiplier: 1.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [310, 520, 815],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 10, y: 5, symbol: "B" }],
    },
    "4": {
      orderInterval: 16,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-beef": 9,
        "pho-bo": 24,
        "banh-mi-pork-lettuce": 9,
        "banh-mi": 24,
        "rolls-shrimp-lettuce": 10,
        "spring-rolls": 24,
      },
      deadlineMultiplier: 0.95,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [405, 675, 1025],
      plateCount: 5,
      bowlCount: 3,
      extraStations: [
        { x: 10, y: 5, symbol: "B" },
        { x: 9, y: 5, symbol: "U" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const NIGHT_MARKET: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "night-market"'),
);
