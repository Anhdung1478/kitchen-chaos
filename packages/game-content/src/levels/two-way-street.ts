import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "two-way-street",
  nameKey: "level.two-way-street",
  theme: "busy-street",
  grid: [
    "########HH#######",
    "#CnvfjhC::CUUUMC#",
    "#C......::.....G#",
    "#b.1....::...2.G#",
    "#k...B..::..C..X#",
    "#u...B..::..C..O#",
    "#c...C..::..C..K#",
    "#p.3....::...4.D#",
    "#s......::.....T#",
    "#ClCCCCC::CWCPCC#",
    "########HH#######",
  ],
  crates: {
    n: "soup-bones",
    v: "rice-noodles",
    f: "beef",
    j: "herbs",
    h: "chicken",
    b: "bread",
    k: "pork",
    u: "cucumber",
    c: "carrot",
    p: "rice-paper",
    s: "shrimp",
    l: "lettuce",
  },
  menu: ["pho-bo", "pho-chicken-herbs", "banh-mi", "rolls-shrimp-lettuce"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 49.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "banh-mi": 25,
        "rolls-shrimp-lettuce": 25,
      },
      deadlineMultiplier: 2.35,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [60, 145, 250],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 21,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "banh-mi": 25,
        "rolls-shrimp-lettuce": 25,
      },
      deadlineMultiplier: 1.65,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [130, 325, 550],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 14.5,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "banh-mi": 25,
        "rolls-shrimp-lettuce": 25,
      },
      deadlineMultiplier: 1.5,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [200, 505, 850],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 5, y: 6, symbol: "B" }],
    },
    "4": {
      orderInterval: 10.5,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-bo": 25,
        "pho-chicken-herbs": 25,
        "banh-mi": 25,
        "rolls-shrimp-lettuce": 25,
      },
      deadlineMultiplier: 1.36,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [195, 685, 1180],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 5, y: 6, symbol: "B" },
        { x: 12, y: 4, symbol: "U" },
      ],
    },
  },
  environment: [
    {
      id: "cars",
      lanes: [
        { axis: "y", at: 8, direction: 1, everySeconds: 10, offsetSeconds: 6, vehicle: "van" },
        {
          axis: "y",
          at: 9,
          direction: -1,
          everySeconds: 10,
          offsetSeconds: 11,
          vehicle: "scooter",
        },
      ],
    },
  ],
  testOnly: false,
};

export const TWO_WAY_STREET: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "two-way-street"'),
);
