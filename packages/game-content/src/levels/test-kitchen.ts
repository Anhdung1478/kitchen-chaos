import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const profile = {
  orderInterval: 30,
  maxActiveOrders: 1,
  recipeWeights: { ramen: 1 },
  deadlineMultiplier: 3,
  starThresholds: [30, 90, 150],
  plateCount: 0,
  bowlCount: 2,
  extraStations: [],
};

const raw = {
  id: "test-kitchen",
  nameKey: "level.test-kitchen",
  theme: "test-kitchen",
  grid: ["########", "##nU.O##", "#g1..4e#", "#K3.2.T#", "##WBhD##", "########"],
  crates: { n: "soup-bones", g: "wheat-noodles", e: "egg", h: "chicken" },
  menu: ["ramen"],
  durationSeconds: 60,
  profiles: { "1": profile, "2": profile, "3": profile, "4": profile },
  environment: [],
  testOnly: true,
};

export const TEST_KITCHEN: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "test-kitchen"'),
);
