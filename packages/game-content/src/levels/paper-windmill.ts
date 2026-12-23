import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "paper-windmill",
  nameKey: "level.paper-windmill",
  theme: "sky-balloons",
  grid: [
    "~~~~~~~~~~~~~~~",
    "~#rt~~UUC~~CC#~",
    "~y..~~...~~..P~",
    "~h..++.2.++..C~",
    "~c..~~...~~..O~",
    "~B.1~~...~~4.C~",
    "~B..~~.3.~~..K~",
    "~e..++...++..D~",
    "~C..~~...~~..T~",
    "~#ku~~FGX~~CC#~",
    "~~~~~~~~~~~~~~~",
  ],
  crates: {
    r: "rice",
    t: "potato",
    y: "curry-block",
    h: "chicken",
    c: "carrot",
    e: "egg",
    k: "pork",
    u: "cucumber",
  },
  menu: ["curry-chicken", "curry-rice", "curry-veggie", "rice-pork-egg"],
  durationSeconds: 330,
  profiles: {
    "1": {
      orderInterval: 60,
      maxActiveOrders: 2,
      recipeWeights: {
        "curry-chicken": 35,
        "curry-rice": 25,
        "curry-veggie": 25,
        "rice-pork-egg": 15,
      },
      deadlineMultiplier: 3.3,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [60, 110, 175],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 32.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "curry-chicken": 35,
        "curry-rice": 25,
        "curry-veggie": 25,
        "rice-pork-egg": 15,
      },
      deadlineMultiplier: 2.6,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [85, 215, 380],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 18.25,
      maxActiveOrders: 4,
      recipeWeights: {
        "curry-chicken": 35,
        "curry-rice": 25,
        "curry-veggie": 25,
        "rice-pork-egg": 15,
      },
      deadlineMultiplier: 2.38,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [130, 325, 585],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 8, y: 1, symbol: "U" }],
    },
    "4": {
      orderInterval: 13.75,
      maxActiveOrders: 5,
      recipeWeights: {
        "curry-chicken": 35,
        "curry-rice": 25,
        "curry-veggie": 25,
        "rice-pork-egg": 15,
      },
      deadlineMultiplier: 2.24,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [190, 470, 805],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 8, y: 1, symbol: "U" },
        { x: 1, y: 8, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "turning-planks",
      restSeconds: 5,
      planks: [
        { pivot: { x: 5, y: 3 }, length: 2, directions: ["W", "S"] },
        { pivot: { x: 5, y: 7 }, length: 2, directions: ["N", "W"] },
        { pivot: { x: 9, y: 3 }, length: 2, directions: ["S", "E"] },
        { pivot: { x: 9, y: 7 }, length: 2, directions: ["E", "N"] },
      ],
    },
  ],
  testOnly: false,
};

export const PAPER_WINDMILL: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "paper-windmill"'),
);
