import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "first-flight",
  nameKey: "level.first-flight",
  theme: "sky-balloons",
  grid: [
    "~~~~~~~~~~~~~~~~",
    "~Cneg#~~~#UUMC#~",
    "~h...C~~~C....W~",
    "~s.1..+++..2..P~",
    "~p...C~~~C....O~",
    "~l...C~~~C....K~",
    "~u.3.B~~~C..4.D~",
    "~C...B~~~#....T~",
    "~#CCC#~~~#CXCC#~",
    "~~~~~~~~~~~~~~~~",
  ],
  crates: {
    n: "soup-bones",
    e: "egg",
    g: "wheat-noodles",
    h: "chicken",
    s: "shrimp",
    p: "rice-paper",
    l: "lettuce",
    u: "cucumber",
  },
  menu: ["ramen-egg", "ramen-chicken", "ramen-shrimp", "rolls-veggie"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 53.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "ramen-egg": 25,
        "ramen-chicken": 25,
        "ramen-shrimp": 25,
        "rolls-veggie": 25,
      },
      deadlineMultiplier: 3.64,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [45, 110, 210],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 29.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "ramen-egg": 25,
        "ramen-chicken": 25,
        "ramen-shrimp": 25,
        "rolls-veggie": 25,
      },
      deadlineMultiplier: 2.79,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [90, 225, 425],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 19,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-egg": 25,
        "ramen-chicken": 25,
        "ramen-shrimp": 25,
        "rolls-veggie": 25,
      },
      deadlineMultiplier: 2.59,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [145, 365, 625],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 10, y: 8, symbol: "U" }],
    },
    "4": {
      orderInterval: 14.5,
      maxActiveOrders: 5,
      recipeWeights: {
        "ramen-egg": 25,
        "ramen-chicken": 25,
        "ramen-shrimp": 25,
        "rolls-veggie": 25,
      },
      deadlineMultiplier: 2.49,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [200, 505, 825],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 10, y: 8, symbol: "U" },
        { x: 5, y: 5, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "turning-planks",
      restSeconds: 8,
      planks: [{ pivot: { x: 6, y: 3 }, length: 3, directions: ["E", "S"] }],
    },
  ],
  testOnly: false,
};

export const FIRST_FLIGHT: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "first-flight"'),
);
