import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "rush-hour",
  nameKey: "level.rush-hour",
  theme: "busy-street",
  grid: [
    "########H########",
    "#CbkuCBB.BBCceoC#",
    "#l.............r#",
    "#C.1.CC...CC.2.p#",
    "#X.3.........4.v#",
    "H:::::::::::::::H",
    "H:::::::::::::::H",
    "H...............H",
    "#T.............G#",
    "#CUUFFCP.COCKDGC#",
    "########H########",
  ],
  crates: {
    b: "bread",
    k: "pork",
    u: "cucumber",
    c: "carrot",
    e: "egg",
    o: "onion",
    l: "lettuce",
    r: "rice",
    p: "rice-paper",
    v: "rice-noodles",
  },
  menu: ["banh-mi", "banh-mi-pork-egg", "rice-pork-egg", "fried-rice", "rolls-pork-noodles"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 49.5,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi": 20,
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "rolls-pork-noodles": 20,
      },
      // Longer for a lone chef than in the other stages (docs/balance.md, "Longer waits alone").
      deadlineMultiplier: 2.92,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [65, 105, 180],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 24.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi": 20,
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "rolls-pork-noodles": 20,
      },
      deadlineMultiplier: 1.66,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [75, 195, 410],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 14,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi": 20,
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "rolls-pork-noodles": 20,
      },
      deadlineMultiplier: 1.45,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [145, 365, 680],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 6, y: 9, symbol: "U" }],
    },
    "4": {
      orderInterval: 10,
      maxActiveOrders: 5,
      recipeWeights: {
        "banh-mi": 20,
        "banh-mi-pork-egg": 20,
        "rice-pork-egg": 20,
        "fried-rice": 20,
        "rolls-pork-noodles": 20,
      },
      deadlineMultiplier: 1.29,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [120, 480, 915],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 6, y: 9, symbol: "U" },
        { x: 5, y: 3, symbol: "B" },
      ],
    },
  },
  environment: [
    {
      id: "walkers",
      routes: [
        {
          path: [
            { x: 8, y: 0 },
            { x: 8, y: 10 },
          ],
          speed: 1.4,
          everySeconds: 12,
          offsetSeconds: 9,
          looks: ["shopper", "porter", "tourist"],
        },
        {
          path: [
            { x: 0, y: 7 },
            { x: 16, y: 7 },
          ],
          speed: 1.4,
          everySeconds: 6,
          offsetSeconds: 5.3,
          looks: ["porter", "tourist", "shopper"],
        },
      ],
    },
    {
      id: "cars",
      lanes: [
        { axis: "x", at: 5, direction: 1, everySeconds: 12, offsetSeconds: 6, vehicle: "van" },
        { axis: "x", at: 6, direction: -1, everySeconds: 12, offsetSeconds: 9, vehicle: "scooter" },
      ],
    },
  ],
  testOnly: false,
};

export const RUSH_HOUR: LevelDef = deepFreeze(parseEntry(LevelDefSchema, raw, 'level "rush-hour"'));
