import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "pho-stall",
  nameKey: "level.pho-stall",
  theme: "night-market",
  grid: [
    "#############",
    "#Cnvgf#CCOOC#",
    "#C....U....C#",
    "#B.1..U..2.W#",
    "#B....C....C#",
    "#C.3.....4.K#",
    "#C.........D#",
    "#CCTCCXCCCCC#",
    "#############",
  ],
  crates: { f: "beef", n: "soup-bones", v: "rice-noodles", g: "chicken" },
  menu: ["pho-plain", "pho-beef", "pho-chicken"],
  durationSeconds: 240,
  profiles: {
    "1": {
      orderInterval: 40,
      maxActiveOrders: 2,
      recipeWeights: { "pho-plain": 40, "pho-beef": 30, "pho-chicken": 30 },
      deadlineMultiplier: 2.85,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [50, 155, 280],
      plateCount: 0,
      bowlCount: 3,
      extraStations: [],
    },
    "2": {
      orderInterval: 21,
      maxActiveOrders: 3,
      recipeWeights: { "pho-plain": 34, "pho-beef": 33, "pho-chicken": 33 },
      deadlineMultiplier: 1.95,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 320, 540],
      plateCount: 0,
      bowlCount: 4,
      extraStations: [],
    },
    "3": {
      orderInterval: 15,
      maxActiveOrders: 4,
      recipeWeights: { "pho-plain": 28, "pho-beef": 36, "pho-chicken": 36 },
      deadlineMultiplier: 1.9,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 460, 765],
      plateCount: 0,
      bowlCount: 5,
      extraStations: [{ x: 1, y: 2, symbol: "B" }],
    },
    "4": {
      orderInterval: 12,
      maxActiveOrders: 5,
      recipeWeights: { "pho-plain": 22, "pho-beef": 39, "pho-chicken": 39 },
      deadlineMultiplier: 1.8,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [95, 605, 945],
      plateCount: 0,
      bowlCount: 6,
      extraStations: [
        { x: 1, y: 2, symbol: "B" },
        { x: 6, y: 4, symbol: "U" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const PHO_STALL: LevelDef = deepFreeze(parseEntry(LevelDefSchema, raw, 'level "pho-stall"'));
