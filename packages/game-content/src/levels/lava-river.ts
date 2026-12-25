import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "lava-river",
  nameKey: "level.lava-river",
  theme: "volcano-rim",
  grid: [
    "#################",
    "#CrkeuC~~CUUUFCC#",
    "#p.....~~......G#",
    "#l.1.........2.G#",
    "#v.............C#",
    "#y...B.~~.C....X#",
    "#h...B.~~.C....O#",
    "#t..3.......4..C#",
    "#C.............C#",
    "#CCCCTC~~CPCCKDC#",
    "#################",
  ],
  crates: {
    r: "rice",
    k: "pork",
    e: "egg",
    u: "cucumber",
    p: "rice-paper",
    l: "lettuce",
    v: "rice-noodles",
    y: "curry-block",
    h: "chicken",
    t: "potato",
  },
  menu: ["curry-rice", "curry-potato", "rice-pork-egg", "rolls-pork-noodles"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 59.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "curry-rice": 22,
        "curry-potato": 34,
        "rice-pork-egg": 22,
        "rolls-pork-noodles": 22,
      },
      // Longer for a lone chef than in the other stages (docs/balance.md, "Longer waits alone").
      deadlineMultiplier: 3.23,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [60, 105, 175],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 27,
      maxActiveOrders: 3,
      recipeWeights: {
        "curry-rice": 22,
        "curry-potato": 34,
        "rice-pork-egg": 22,
        "rolls-pork-noodles": 22,
      },
      deadlineMultiplier: 2.06,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [75, 195, 365],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 14.75,
      maxActiveOrders: 4,
      recipeWeights: {
        "curry-rice": 22,
        "curry-potato": 34,
        "rice-pork-egg": 22,
        "rolls-pork-noodles": 22,
      },
      deadlineMultiplier: 1.81,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [120, 295, 590],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 14, y: 1, symbol: "F" }],
    },
    "4": {
      orderInterval: 11.25,
      maxActiveOrders: 5,
      recipeWeights: {
        "curry-rice": 25,
        "curry-potato": 25,
        "rice-pork-egg": 25,
        "rolls-pork-noodles": 25,
      },
      deadlineMultiplier: 1.55,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [125, 490, 910],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 14, y: 1, symbol: "F" },
        { x: 10, y: 5, symbol: "U" },
      ],
    },
  },
  environment: [{ id: "eruption", firstSeconds: 22, everySeconds: 41, embers: [3, 5, 6, 7] }],
  testOnly: false,
};

export const LAVA_RIVER: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "lava-river"'),
);
