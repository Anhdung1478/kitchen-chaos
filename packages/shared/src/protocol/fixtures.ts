// Valid example payloads for the protocol tests. Not exported from the package index.
import type { MatchResult, MatchStart, Snapshot } from "./match";

export const USER_A = "6f1c2e3a-8b4d-4c5e-9f60-718293a4b5c6";
export const USER_B = "0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a";
export const MATCH_ID = "3c2b1a09-8f7e-4d6c-9b5a-4e3d2c1b0a99";

export const keyframe: Snapshot = {
  tick: 180,
  full: true,
  ack: 42,
  timeLeft: 239.9,
  score: 0,
  combo: 1,
  players: [
    { slot: 0, x: 250, y: 300, facing: 64, flags: 33, vx: 0, vy: -420, dashT: 0, dashCd: 12 },
    { slot: 1, x: 1150, y: 300, facing: 192, flags: 32 },
  ],
  items: [
    { id: 1, def: "pot", loc: { t: "station", id: 7 } },
    {
      id: 2,
      def: "rice",
      state: "cooked",
      method: "boil",
      progress: 100,
      burn: 35,
      loc: { t: "in", item: 1, index: 0 },
    },
    { id: 3, def: "egg", state: "raw", loc: { t: "held", slot: 1 } },
    { id: 4, def: "onion", state: "chopped", loc: { t: "floor", x: 420, y: 515 } },
    { id: 5, def: "carrot", state: "raw", loc: { t: "fly", x: 600, y: 400, dx: 800, dy: 0 } },
    { id: 6, def: "dirty-stack", stack: { plates: 2, bowls: 1 }, loc: { t: "station", id: 9 } },
  ],
  removedItems: [17, 18],
  stations: [
    { id: 7, onFire: false },
    { id: 8, progress: 40, plates: 1, bowls: 0 },
  ],
  orders: [{ id: 1, recipeId: "fried-rice", timeLeft: 62.5, duration: 80 }],
  env: [{ id: "gangplank", phase: 0, since: 0 }],
};

export const matchStart: MatchStart = {
  matchId: MATCH_ID,
  levelId: "starter-kitchen",
  seed: 123456789,
  playerCount: 2,
  profile: {
    orderInterval: 22,
    maxActiveOrders: 3,
    recipeWeights: { "banh-mi": 1, "fried-rice": 1 },
    deadlineMultiplier: 1,
    starThresholds: [60, 120, 180],
    plateCount: 4,
    bowlCount: 0,
    extraStations: [{ x: 6, y: 4, symbol: "B" }],
  },
  players: [
    { userId: USER_A, slot: 0, chefId: "tomato", displayName: "Alice" },
    { userId: USER_B, slot: 1, chefId: "basil", displayName: "Bình" },
  ],
  serverTime: 1_765_000_000_000,
  startsAtTick: 180,
  keyframe,
};

export const matchResult: MatchResult = {
  matchId: MATCH_ID,
  levelId: "starter-kitchen",
  playerCount: 2,
  score: 134,
  stars: 2,
  starThresholds: [60, 120, 180],
  ordersCompleted: 6,
  ordersFailed: 1,
  tipsTotal: 44,
  bestCombo: 3,
  players: [
    {
      userId: USER_A,
      slot: 0,
      chefId: "tomato",
      displayName: "Alice",
      stats: {
        ordersDelivered: 4,
        itemsChopped: 9,
        itemsCooked: 5,
        dishesWashed: 2,
        itemsThrown: 1,
      },
    },
    {
      userId: USER_B,
      slot: 1,
      chefId: "basil",
      displayName: "Bình",
      stats: {
        ordersDelivered: 2,
        itemsChopped: 3,
        itemsCooked: 7,
        dishesWashed: 4,
        itemsThrown: 0,
      },
    },
  ],
};
