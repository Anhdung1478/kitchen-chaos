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
        "ramen-shrimp-egg": 20,
        "pho-bo": 20,
        "pho-chicken-herbs": 20,
        "rolls-shrimp-lettuce": 20,
      },
      deadlineMultiplier: 3.27,
      // A starting value of docs/plans/milestone-12.md (B7): an estimate, to be retuned.
      starThresholds: [55, 105, 170],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 29.5,
      maxActiveOrders: 3,
      recipeWeights: {
        ramen: 20,
        "ramen-shrimp-egg": 20,
        "pho-bo": 20,
        "pho-chicken-herbs": 20,
        "rolls-shrimp-lettuce": 20,
      },
      deadlineMultiplier: 2.45,
      // A starting value of docs/plans/milestone-12.md (B7): an estimate, to be retuned.
      starThresholds: [85, 205, 335],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 18,
      maxActiveOrders: 4,
      recipeWeights: {
        ramen: 19,
        "ramen-shrimp-egg": 28,
        "pho-bo": 17,
        "pho-chicken-herbs": 22,
        "rolls-shrimp-lettuce": 14,
      },
      deadlineMultiplier: 2.21,
      // A starting value of docs/plans/milestone-12.md (B7): an estimate, to be retuned.
      starThresholds: [125, 310, 540],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 5, y: 9, symbol: "U" }],
    },
    "4": {
      orderInterval: 13.5,
      maxActiveOrders: 5,
      recipeWeights: {
        ramen: 19,
        "ramen-shrimp-egg": 28,
        "pho-bo": 18,
        "pho-chicken-herbs": 21,
        "rolls-shrimp-lettuce": 14,
      },
      deadlineMultiplier: 2.05,
      // A starting value of docs/plans/milestone-12.md (B7): an estimate, to be retuned.
      starThresholds: [165, 415, 735],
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
