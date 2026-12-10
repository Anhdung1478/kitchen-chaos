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
    "#C............C#",
    "#K.CC..CC..BB.T#",
    "#D3..........4W#",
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
    "2": {
      orderInterval: 26,
      maxActiveOrders: 3,
      recipeWeights: { "pho-bo": 30, "banh-mi": 40, "spring-rolls": 30 },
      deadlineMultiplier: 1.1,
      starThresholds: [65, 125, 190],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "3": {
      orderInterval: 21,
      maxActiveOrders: 4,
      recipeWeights: { "pho-bo": 35, "banh-mi": 30, "spring-rolls": 35 },
      deadlineMultiplier: 1.0,
      starThresholds: [90, 170, 255],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 10, y: 5, symbol: "B" }],
    },
    "4": {
      orderInterval: 17,
      maxActiveOrders: 5,
      recipeWeights: { "pho-bo": 40, "banh-mi": 20, "spring-rolls": 40 },
      deadlineMultiplier: 0.95,
      starThresholds: [120, 225, 335],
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
