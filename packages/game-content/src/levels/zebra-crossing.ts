import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "zebra-crossing",
  nameKey: "level.zebra-crossing",
  theme: "busy-street",
  grid: [
    "###############",
    "#CrkeCBBCcouCC#",
    "#.............#",
    "#X...CC.CC...C#",
    "#..1.......2..#",
    "H:::::::::::::H",
    "#..3.......4..#",
    "#...CC.C.CC...#",
    "#.............#",
    "#CUFGCPCOCDKTC#",
    "###############",
  ],
  crates: {
    r: "rice",
    k: "pork",
    e: "egg",
    c: "carrot",
    o: "onion",
    u: "cucumber",
  },
  menu: ["rice-pork-cucumber", "fried-rice-carrot", "fried-rice-onion", "rice-pork-egg"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 44.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "rice-pork-cucumber": 25,
        "fried-rice-carrot": 25,
        "fried-rice-onion": 25,
        "rice-pork-egg": 25,
      },
      deadlineMultiplier: 2.48,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [50, 130, 235],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: {
        "rice-pork-cucumber": 25,
        "fried-rice-carrot": 25,
        "fried-rice-onion": 25,
        "rice-pork-egg": 25,
      },
      deadlineMultiplier: 1.82,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [115, 295, 515],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 15,
      maxActiveOrders: 4,
      recipeWeights: {
        "rice-pork-cucumber": 25,
        "fried-rice-carrot": 25,
        "fried-rice-onion": 25,
        "rice-pork-egg": 25,
      },
      deadlineMultiplier: 1.65,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [180, 455, 765],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 5, y: 9, symbol: "F" }],
    },
    "4": {
      orderInterval: 11,
      maxActiveOrders: 5,
      recipeWeights: {
        "rice-pork-cucumber": 25,
        "fried-rice-carrot": 25,
        "fried-rice-onion": 25,
        "rice-pork-egg": 25,
      },
      deadlineMultiplier: 1.53,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [165, 620, 1015],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 5, y: 9, symbol: "F" },
        { x: 5, y: 3, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "cars",
      lanes: [
        { axis: "x", at: 5, direction: 1, everySeconds: 12, offsetSeconds: 6, vehicle: "van" },
      ],
    },
  ],
  testOnly: false,
};

export const ZEBRA_CROSSING: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "zebra-crossing"'),
);
