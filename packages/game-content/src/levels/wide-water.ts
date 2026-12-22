import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "wide-water",
  nameKey: "level.wide-water",
  theme: "floating-restaurant",
  grid: [
    "##############",
    "#CCPWCOOCKCDC#",
    "#v..........X#",
    "#u..........T#",
    "#n..B~~~~C..U#",
    "#g.1.~~~~.2.U#",
    "#e...~~~~C..M#",
    "#h.3.~~~~.4.U#",
    "#s..B~~~~C..C#",
    "#Cpl#~~~~#CCC#",
    "#####~~~~#####",
  ],
  crates: {
    n: "soup-bones",
    g: "wheat-noodles",
    e: "egg",
    h: "chicken",
    s: "shrimp",
    v: "rice-noodles",
    u: "cucumber",
    p: "rice-paper",
    l: "lettuce",
  },
  menu: ["ramen-shrimp-egg", "ramen", "spring-rolls", "rolls-veggie"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        "ramen-shrimp-egg": 24,
        ramen: 24,
        "spring-rolls": 23,
        "rolls-veggie": 29,
      },
      deadlineMultiplier: 2.47,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [50, 130, 230],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 23,
      maxActiveOrders: 3,
      recipeWeights: {
        "ramen-shrimp-egg": 25,
        ramen: 25,
        "spring-rolls": 25,
        "rolls-veggie": 25,
      },
      deadlineMultiplier: 1.88,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 260, 465],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 15,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-shrimp-egg": 27,
        ramen: 27,
        "spring-rolls": 27,
        "rolls-veggie": 19,
      },
      deadlineMultiplier: 1.79,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [155, 390, 680],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 12, y: 8, symbol: "U" }],
    },
    "4": {
      orderInterval: 11.5,
      maxActiveOrders: 5,
      recipeWeights: {
        "ramen-shrimp-egg": 27,
        ramen: 28,
        "spring-rolls": 28,
        "rolls-veggie": 17,
      },
      deadlineMultiplier: 1.74,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [195, 490, 900],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 12, y: 8, symbol: "U" },
        { x: 9, y: 4, symbol: "B" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const WIDE_WATER: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "wide-water"'),
);
