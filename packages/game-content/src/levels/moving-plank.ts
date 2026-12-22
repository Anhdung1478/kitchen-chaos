import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "moving-plank",
  nameKey: "level.moving-plank",
  theme: "floating-restaurant",
  grid: [
    "#############",
    "#CCBCCCrythC#",
    "#C.........C#",
    "#C..~~C~~C~~~",
    "#X.1~U....G~~",
    "#C..=..2..O~~",
    "#T.3~U.4..P~~",
    "#C..~~C~~C~~~",
    "#D.........C#",
    "#CCKCBCCplkC#",
    "#############",
  ],
  crates: {
    r: "rice",
    y: "curry-block",
    t: "potato",
    h: "chicken",
    p: "rice-paper",
    l: "lettuce",
    k: "pork",
  },
  menu: ["curry-plain", "curry-chicken", "curry-potato", "rolls-pork"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        "curry-plain": 34,
        "curry-chicken": 22,
        "curry-potato": 22,
        "rolls-pork": 22,
      },
      deadlineMultiplier: 2.86,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 135, 245],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 23,
      maxActiveOrders: 3,
      recipeWeights: {
        "curry-plain": 28,
        "curry-chicken": 24,
        "curry-potato": 24,
        "rolls-pork": 24,
      },
      deadlineMultiplier: 2.18,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 270, 465],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 16.5,
      maxActiveOrders: 4,
      recipeWeights: {
        "curry-plain": 22,
        "curry-chicken": 26,
        "curry-potato": 26,
        "rolls-pork": 26,
      },
      deadlineMultiplier: 2.05,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [165, 410, 695],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 4, y: 1, symbol: "B" }],
    },
    "4": {
      orderInterval: 13,
      maxActiveOrders: 5,
      recipeWeights: {
        "curry-plain": 16,
        "curry-chicken": 28,
        "curry-potato": 28,
        "rolls-pork": 28,
      },
      deadlineMultiplier: 1.97,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [190, 560, 925],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 4, y: 1, symbol: "B" },
        { x: 6, y: 7, symbol: "G" },
      ],
    },
  },
  environment: [
    { id: "gangplank", extendedSeconds: 16, retractedSeconds: 8, startsExtended: true },
  ],
  testOnly: false,
};

export const MOVING_PLANK: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "moving-plank"'),
);
