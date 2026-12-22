// A kitchen with a crate of every ingredient of the real content and every station, so that every
// dish can be cooked and compared in one place. It has no menu of its own: a test gives it one with
// withMenu. Never shipped as a level; used by tests and by the balance script.
import type { LevelDef } from "@kc/game-content";
import type { DifficultyProfile } from "@kc/shared";

const profile: DifficultyProfile = {
  orderInterval: 40,
  maxActiveOrders: 2,
  recipeWeights: {},
  deadlineMultiplier: 2,
  starThresholds: [10, 20, 30],
  plateCount: 3,
  bowlCount: 3,
  extraStations: [],
};

export const ALL_KITCHEN: LevelDef = {
  id: "all-kitchen",
  nameKey: "level.all-kitchen",
  grid: [
    "###############",
    "#CbkucorenvfOC#",
    "#C...........h#",
    "#p.1.......2.U#",
    "#s...CCCCC...F#",
    "#l...CCCCC...M#",
    "#g.3.......4.G#",
    "#a...........G#",
    "#t...........T#",
    "#CyBBPWKCDCCCC#",
    "###############",
  ],
  crates: {
    b: "bread",
    k: "pork",
    u: "cucumber",
    c: "carrot",
    o: "onion",
    r: "rice",
    e: "egg",
    n: "soup-bones",
    v: "rice-noodles",
    f: "beef",
    h: "herbs",
    p: "rice-paper",
    s: "shrimp",
    l: "lettuce",
    g: "wheat-noodles",
    a: "chicken",
    t: "potato",
    y: "curry-block",
  },
  menu: [],
  durationSeconds: 300,
  profiles: { "1": profile, "2": profile, "3": profile, "4": profile },
  environment: [],
  theme: "test-kitchen",
  testOnly: true,
};
