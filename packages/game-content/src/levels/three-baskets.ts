import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "three-baskets",
  nameKey: "level.three-baskets",
  theme: "sky-balloons",
  grid: [
    "~~~~~~~~~~~~~~~~~",
    "~Cfhj#~~~#UUnvM#~",
    "~p...B~~~C.....X~",
    "~l.1.B~~~C.2...G~",
    "~C....+++......G~",
    "~CksC#+~~~~~~+~~~",
    "~~~~~~+~~~~~~+~~~",
    "~~~K....3.4....O~",
    "~~~D...........T~",
    "~~~#CCWCCCCPCCC#~",
    "~~~~~~~~~~~~~~~~~",
  ],
  crates: {
    n: "soup-bones",
    v: "rice-noodles",
    f: "beef",
    h: "chicken",
    j: "herbs",
    p: "rice-paper",
    k: "pork",
    s: "shrimp",
    l: "lettuce",
  },
  menu: ["pho-bo", "pho-chicken", "rolls-shrimp-lettuce", "rolls-pork"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 55,
      maxActiveOrders: 2,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken": 25,
        "rolls-shrimp-lettuce": 25,
        "rolls-pork": 25,
      },
      deadlineMultiplier: 3.6,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [50, 95, 185],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 28.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken": 25,
        "rolls-shrimp-lettuce": 25,
        "rolls-pork": 25,
      },
      deadlineMultiplier: 2.98,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [90, 220, 385],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 18.5,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken": 25,
        "rolls-shrimp-lettuce": 25,
        "rolls-pork": 25,
      },
      deadlineMultiplier: 2.76,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [125, 315, 570],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 9, y: 2, symbol: "U" }],
    },
    "4": {
      orderInterval: 14,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken": 25,
        "rolls-shrimp-lettuce": 25,
        "rolls-pork": 25,
      },
      deadlineMultiplier: 2.64,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [175, 440, 770],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 9, y: 2, symbol: "U" },
        { x: 4, y: 5, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "turning-planks",
      restSeconds: 6,
      planks: [
        { pivot: { x: 6, y: 4 }, length: 3, directions: ["E", "S"] },
        { pivot: { x: 13, y: 5 }, length: 2, directions: ["E", "S"] },
      ],
    },
  ],
  testOnly: false,
};

export const THREE_BASKETS: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "three-baskets"'),
);
