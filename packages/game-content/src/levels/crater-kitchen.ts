import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "crater-kitchen",
  nameKey: "level.crater-kitchen",
  theme: "volcano-rim",
  grid: [
    "#################",
    "#CbkelCBBCrucoCC#",
    "#...............#",
    "#.1...~~~~~...2.#",
    "#y..~~.....~~..G#",
    "#h.....CXC.....G#",
    "#t..~~.....~~..C#",
    "#.3...~~~~~...4.#",
    "#...............#",
    "#CUUFFCPCOCKDTCC#",
    "#################",
  ],
  crates: {
    b: "bread",
    k: "pork",
    e: "egg",
    l: "lettuce",
    r: "rice",
    u: "cucumber",
    c: "carrot",
    o: "onion",
    y: "curry-block",
    h: "chicken",
    t: "potato",
  },
  menu: ["banh-mi-pork-egg", "rice-pork-egg", "fried-rice", "curry-rice", "banh-mi"],
  durationSeconds: 330,
  profiles: {
    "1": {
      orderInterval: 47,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "curry-rice": 20,
        "banh-mi": 20,
      },
      // More than the balance rules allow: a named exception of the chapter test, for the time that
      // fires keep a lone chef off the stations (docs/balance.md, Chapter 6).
      deadlineMultiplier: 3.4,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [65, 120, 220],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 25,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "curry-rice": 20,
        "banh-mi": 20,
      },
      deadlineMultiplier: 1.68,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 275, 455],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 14.25,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "curry-rice": 20,
        "banh-mi": 20,
      },
      deadlineMultiplier: 1.4,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [160, 405, 710],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 6, y: 9, symbol: "U" }],
    },
    "4": {
      orderInterval: 10.5,
      maxActiveOrders: 5,
      recipeWeights: {
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "curry-rice": 20,
        "banh-mi": 20,
      },
      deadlineMultiplier: 1.35,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [215, 540, 970],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 6, y: 9, symbol: "U" },
        { x: 15, y: 6, symbol: "G" },
      ],
    },
  },
  environment: [{ id: "eruption", firstSeconds: 20, everySeconds: 38, embers: [4, 6, 7, 8] }],
  testOnly: false,
};

export const CRATER_KITCHEN: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "crater-kitchen"'),
);
