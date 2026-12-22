import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "narrow-alley",
  nameKey: "level.narrow-alley",
  theme: "night-market",
  grid: [
    "#################",
    "#CnvfgCCOOCplkuC#",
    "#1.............2#",
    "#.GGCCBC.CBCCUU.#",
    "#3.............4#",
    "#CTCKDCWPCCXCCCC#",
    "#################",
  ],
  crates: {
    k: "pork",
    u: "cucumber",
    f: "beef",
    n: "soup-bones",
    v: "rice-noodles",
    p: "rice-paper",
    l: "lettuce",
    g: "chicken",
  },
  menu: ["pho-beef", "pho-chicken", "rolls-veggie", "rolls-pork"],
  durationSeconds: 240,
  profiles: {
    "1": {
      orderInterval: 40,
      maxActiveOrders: 2,
      recipeWeights: { "pho-beef": 25, "pho-chicken": 25, "rolls-veggie": 25, "rolls-pork": 25 },
      deadlineMultiplier: 2.4,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [45, 145, 255],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 19,
      maxActiveOrders: 3,
      recipeWeights: { "pho-beef": 27, "pho-chicken": 27, "rolls-veggie": 19, "rolls-pork": 27 },
      deadlineMultiplier: 1.7,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 315, 550],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 13,
      maxActiveOrders: 4,
      recipeWeights: { "pho-beef": 28, "pho-chicken": 28, "rolls-veggie": 16, "rolls-pork": 28 },
      deadlineMultiplier: 1.65,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [135, 490, 825],
      plateCount: 4,
      bowlCount: 4,
      extraStations: [{ x: 12, y: 3, symbol: "U" }],
    },
    "4": {
      orderInterval: 10,
      maxActiveOrders: 5,
      recipeWeights: { "pho-beef": 29, "pho-chicken": 29, "rolls-veggie": 13, "rolls-pork": 29 },
      deadlineMultiplier: 1.55,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [100, 660, 1070],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 12, y: 3, symbol: "U" },
        { x: 4, y: 3, symbol: "G" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const NARROW_ALLEY: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "narrow-alley"'),
);
