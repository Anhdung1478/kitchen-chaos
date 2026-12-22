import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "slow-simmer",
  nameKey: "level.slow-simmer",
  theme: "floating-restaurant",
  grid: [
    "###########~~",
    "#CrythCOCC#~~",
    "#B.......CP##",
    "#B.1.....2.U#",
    "#k..CCCC...F#",
    "#u..CCCC...U#",
    "#e.3.....4.G#",
    "#c.......CK##",
    "#CoCXCDCTC#~~",
    "###########~~",
  ],
  crates: {
    r: "rice",
    y: "curry-block",
    t: "potato",
    h: "chicken",
    k: "pork",
    u: "cucumber",
    e: "egg",
    c: "carrot",
    o: "onion",
  },
  menu: ["curry-rice", "curry-veggie", "rice-pork-cucumber", "fried-rice"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        "curry-rice": 18,
        "curry-veggie": 18,
        "rice-pork-cucumber": 46,
        "fried-rice": 18,
      },
      deadlineMultiplier: 2.1,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [60, 105, 205],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 23,
      maxActiveOrders: 3,
      recipeWeights: {
        "curry-rice": 22,
        "curry-veggie": 22,
        "rice-pork-cucumber": 34,
        "fried-rice": 22,
      },
      deadlineMultiplier: 1.6,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 255, 460],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 15.5,
      maxActiveOrders: 4,
      recipeWeights: {
        "curry-rice": 25,
        "curry-veggie": 25,
        "rice-pork-cucumber": 25,
        "fried-rice": 25,
      },
      deadlineMultiplier: 1.53,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [165, 410, 725],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 4, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 12,
      maxActiveOrders: 5,
      recipeWeights: {
        "curry-rice": 27,
        "curry-veggie": 27,
        "rice-pork-cucumber": 19,
        "fried-rice": 27,
      },
      deadlineMultiplier: 1.49,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [215, 565, 960],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 4, y: 4, symbol: "B" },
        { x: 7, y: 5, symbol: "B" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const SLOW_SIMMER: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "slow-simmer"'),
);
