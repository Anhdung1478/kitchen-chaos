import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "above-the-clouds",
  nameKey: "level.above-the-clouds",
  theme: "sky-balloons",
  grid: [
    "~~~~~~~~~~~~~~~~~",
    "~~~#hesCBBfjl#~~~",
    "~~~p.........v~~~",
    "~~~C...1.4...C~~~",
    "~~~~~~+~~~+~~~~~~",
    "~~~~~~+~~~+~~~~~~",
    "~#UUU#+~~~+#PWC#~",
    "~M...2.~~~.3...O~",
    "~M.....+++.....K~",
    "~#ngXC#~~~#CDTC#~",
    "~~~~~~~~~~~~~~~~~",
  ],
  crates: {
    n: "soup-bones",
    e: "egg",
    g: "wheat-noodles",
    v: "rice-noodles",
    h: "chicken",
    s: "shrimp",
    f: "beef",
    j: "herbs",
    l: "lettuce",
    p: "rice-paper",
  },
  menu: ["ramen", "ramen-shrimp-egg", "pho-bo", "pho-chicken-herbs", "rolls-shrimp-lettuce"],
  durationSeconds: 330,
  profiles: {
    "1": {
      orderInterval: 54.5,
      maxActiveOrders: 2,
      recipeWeights: {
        ramen: 20,
        "ramen-shrimp-egg": 16,
        "pho-bo": 21,
        "pho-chicken-herbs": 19,
        "rolls-shrimp-lettuce": 24,
      },
      // Longer for a lone chef than in the other stages (docs/balance.md, "Longer waits alone").
      deadlineMultiplier: 4.39,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 100, 170],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 29.5,
      maxActiveOrders: 3,
      recipeWeights: {
        ramen: 20,
        "ramen-shrimp-egg": 16,
        "pho-bo": 21,
        "pho-chicken-herbs": 19,
        "rolls-shrimp-lettuce": 24,
      },
      deadlineMultiplier: 2.5,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [75, 185, 355],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 18,
      maxActiveOrders: 4,
      recipeWeights: {
        ramen: 20,
        "ramen-shrimp-egg": 24,
        "pho-bo": 20,
        "pho-chicken-herbs": 20,
        "rolls-shrimp-lettuce": 16,
      },
      deadlineMultiplier: 2.23,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 260, 505],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 5, y: 9, symbol: "U" }],
    },
    "4": {
      orderInterval: 13,
      maxActiveOrders: 5,
      recipeWeights: {
        ramen: 20,
        "ramen-shrimp-egg": 20,
        "pho-bo": 20,
        "pho-chicken-herbs": 20,
        "rolls-shrimp-lettuce": 20,
      },
      deadlineMultiplier: 2.05,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [135, 345, 690],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 5, y: 9, symbol: "U" },
        { x: 7, y: 1, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "turning-planks",
      restSeconds: 5,
      planks: [
        { pivot: { x: 6, y: 4 }, length: 3, directions: ["S", "E"] },
        { pivot: { x: 10, y: 4 }, length: 3, directions: ["E", "S"] },
        { pivot: { x: 7, y: 8 }, length: 3, directions: ["E", "N"] },
      ],
    },
  ],
  testOnly: false,
};

export const ABOVE_THE_CLOUDS: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "above-the-clouds"'),
);
