import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "night-market",
  nameKey: "level.night-market",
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
  menu: ["pho-bo", "banh-mi", "spring-rolls"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 40,
      maxActiveOrders: 2,
      recipeWeights: { "pho-bo": 20, "banh-mi": 55, "spring-rolls": 25 },
      deadlineMultiplier: 1.6,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 170, 290],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 26,
      maxActiveOrders: 3,
      recipeWeights: { "pho-bo": 30, "banh-mi": 40, "spring-rolls": 30 },
      deadlineMultiplier: 1.1,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [210, 350, 560],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "3": {
      orderInterval: 21,
      maxActiveOrders: 4,
      recipeWeights: { "pho-bo": 35, "banh-mi": 30, "spring-rolls": 35 },
      deadlineMultiplier: 1.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [300, 495, 755],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 10, y: 5, symbol: "B" }],
    },
    "4": {
      orderInterval: 17,
      maxActiveOrders: 5,
      recipeWeights: { "pho-bo": 40, "banh-mi": 20, "spring-rolls": 40 },
      deadlineMultiplier: 0.95,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [365, 610, 935],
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
