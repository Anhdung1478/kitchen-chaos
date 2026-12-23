import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "two-planks",
  nameKey: "level.two-planks",
  theme: "sky-balloons",
  grid: [
    "~~~~~~~~~~~~~~~~~",
    "~Crkc#~~~#UUUFC#~",
    "~h....+++......F~",
    "~t.1.C~~~C..2..G~",
    "~y...C~~~C.....X~",
    "~e...B~~~C.CC..O~",
    "~u...B~~~C.CC..P~",
    "~C.3.C~~~C..4..K~",
    "~C....+++......D~",
    "~#CCC#~~~#CCCTC#~",
    "~~~~~~~~~~~~~~~~~",
  ],
  crates: {
    r: "rice",
    k: "pork",
    c: "carrot",
    h: "chicken",
    t: "potato",
    y: "curry-block",
    e: "egg",
    u: "cucumber",
  },
  menu: ["curry-chicken", "curry-potato", "rice-pork-cucumber", "fried-rice-carrot"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 53.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "curry-chicken": 30,
        "curry-potato": 30,
        "rice-pork-cucumber": 20,
        "fried-rice-carrot": 20,
      },
      deadlineMultiplier: 3.2,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [45, 120, 195],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 26.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "curry-chicken": 30,
        "curry-potato": 30,
        "rice-pork-cucumber": 20,
        "fried-rice-carrot": 20,
      },
      deadlineMultiplier: 2.44,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [95, 235, 415],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 18.75,
      maxActiveOrders: 4,
      recipeWeights: {
        "curry-chicken": 25,
        "curry-potato": 25,
        "rice-pork-cucumber": 25,
        "fried-rice-carrot": 25,
      },
      deadlineMultiplier: 2.23,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [145, 355, 610],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 11, y: 5, symbol: "U" }],
    },
    "4": {
      orderInterval: 14.25,
      maxActiveOrders: 5,
      recipeWeights: {
        "curry-chicken": 25,
        "curry-potato": 25,
        "rice-pork-cucumber": 25,
        "fried-rice-carrot": 25,
      },
      deadlineMultiplier: 2.12,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [190, 475, 800],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 11, y: 5, symbol: "U" },
        { x: 5, y: 7, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "turning-planks",
      restSeconds: 7,
      planks: [
        { pivot: { x: 6, y: 2 }, length: 3, directions: ["E", "S"] },
        { pivot: { x: 8, y: 8 }, length: 3, directions: ["N", "W"] },
      ],
    },
  ],
  testOnly: false,
};

export const TWO_PLANKS: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "two-planks"'),
);
