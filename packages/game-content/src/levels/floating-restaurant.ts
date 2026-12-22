import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "floating-restaurant",
  nameKey: "level.floating-restaurant",
  grid: [
    "#################",
    "#CngehrC~CUUUMOC#",
    "#t......C......C#",
    "#c.BB.1.~.2....K#",
    "#y......C..CC..D#",
    "#p......=..CC..W#",
    "#s.BB.3.~.4....P#",
    "#l......C......T#",
    "#CvCCCCC~CUMCXCC#",
    "#################",
  ],
  crates: {
    n: "soup-bones",
    g: "wheat-noodles",
    e: "egg",
    h: "chicken",
    r: "rice",
    t: "potato",
    c: "carrot",
    y: "curry-block",
    p: "rice-paper",
    s: "shrimp",
    l: "lettuce",
    v: "rice-noodles",
  },
  menu: ["ramen", "curry-rice", "spring-rolls"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 55,
      maxActiveOrders: 2,
      recipeWeights: { ramen: 30, "curry-rice": 15, "spring-rolls": 55 },
      deadlineMultiplier: 2.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [70, 120, 220],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 34,
      maxActiveOrders: 3,
      recipeWeights: { ramen: 30, "curry-rice": 25, "spring-rolls": 45 },
      deadlineMultiplier: 1.2,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [170, 285, 470],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "3": {
      orderInterval: 27,
      maxActiveOrders: 4,
      recipeWeights: { ramen: 35, "curry-rice": 30, "spring-rolls": 35 },
      deadlineMultiplier: 1.1,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [250, 420, 670],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 11, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 22,
      maxActiveOrders: 4,
      recipeWeights: { ramen: 40, "curry-rice": 40, "spring-rolls": 20 },
      deadlineMultiplier: 1.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [335, 560, 850],
      plateCount: 5,
      bowlCount: 3,
      extraStations: [
        { x: 11, y: 4, symbol: "B" },
        { x: 12, y: 4, symbol: "U" },
      ],
    },
  },
  environment: [
    { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true },
  ],
  testOnly: false,
};

export const FLOATING_RESTAURANT: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "floating-restaurant"'),
);
