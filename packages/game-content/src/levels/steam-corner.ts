import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "steam-corner",
  nameKey: "level.steam-corner",
  theme: "night-market",
  grid: [
    "##############",
    "#CMMCOOCCbkGC#",
    "#C..........G#",
    "#p.1......2.B#",
    "#s....CCCCCXC#",
    "#l.3..C#######",
    "#u..4.K#######",
    "#B....C#######",
    "#CBTDP########",
    "##############",
  ],
  crates: { b: "bread", k: "pork", u: "cucumber", p: "rice-paper", s: "shrimp", l: "lettuce" },
  menu: ["rolls-shrimp", "rolls-shrimp-lettuce", "rolls-veggie", "banh-mi-pork-lettuce"],
  durationSeconds: 240,
  profiles: {
    "1": {
      orderInterval: 40,
      maxActiveOrders: 2,
      recipeWeights: {
        "rolls-shrimp": 28,
        "rolls-shrimp-lettuce": 24,
        "rolls-veggie": 22,
        "banh-mi-pork-lettuce": 26,
      },
      deadlineMultiplier: 2.6,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 160, 285],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 20,
      maxActiveOrders: 3,
      recipeWeights: {
        "rolls-shrimp": 20,
        "rolls-shrimp-lettuce": 26,
        "rolls-veggie": 22,
        "banh-mi-pork-lettuce": 32,
      },
      deadlineMultiplier: 1.8,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 330, 580],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 14,
      maxActiveOrders: 4,
      recipeWeights: {
        "rolls-shrimp": 16,
        "rolls-shrimp-lettuce": 28,
        "rolls-veggie": 21,
        "banh-mi-pork-lettuce": 35,
      },
      deadlineMultiplier: 1.75,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [115, 505, 850],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 1, y: 2, symbol: "M" }],
    },
    "4": {
      orderInterval: 11,
      maxActiveOrders: 5,
      recipeWeights: {
        "rolls-shrimp": 12,
        "rolls-shrimp-lettuce": 30,
        "rolls-veggie": 20,
        "banh-mi-pork-lettuce": 38,
      },
      deadlineMultiplier: 1.65,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [90, 650, 1085],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 1, y: 2, symbol: "M" },
        { x: 8, y: 1, symbol: "G" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const STEAM_CORNER: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "steam-corner"'),
);
