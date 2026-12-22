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
    "#..BBGG..UUMM..#",
    "#p............l#",
    "#s.CCCC..CCCC.g#",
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
    g: "chicken",
  },
  menu: ["pho-bo", "pho-chicken-herbs", "banh-mi", "rolls-pork", "spring-rolls"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 38,
      maxActiveOrders: 2,
      recipeWeights: {
        "pho-bo": 16,
        "pho-chicken-herbs": 16,
        "banh-mi": 14,
        "rolls-pork": 30,
        "spring-rolls": 24,
      },
      deadlineMultiplier: 1.8,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 175, 295],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 18,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-bo": 18,
        "pho-chicken-herbs": 18,
        "banh-mi": 18,
        "rolls-pork": 25,
        "spring-rolls": 21,
      },
      deadlineMultiplier: 1.3,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [115, 355, 625],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 11,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-bo": 20,
        "pho-chicken-herbs": 20,
        "banh-mi": 22,
        "rolls-pork": 19,
        "spring-rolls": 19,
      },
      deadlineMultiplier: 1.25,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [140, 545, 935],
      plateCount: 4,
      bowlCount: 4,
      extraStations: [{ x: 10, y: 5, symbol: "B" }],
    },
    "4": {
      orderInterval: 8,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-bo": 22,
        "pho-chicken-herbs": 22,
        "banh-mi": 26,
        "rolls-pork": 14,
        "spring-rolls": 16,
      },
      deadlineMultiplier: 1.1,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 715, 1270],
      plateCount: 5,
      bowlCount: 4,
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
