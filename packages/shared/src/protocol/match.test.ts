import { describe, expect, it } from "vitest";
import { PLAYER_COUNTS } from "../constants";
import { keyframe, MATCH_ID, matchResult, matchStart, USER_A, USER_B } from "./fixtures";
import {
  DifficultyProfileSchema,
  GameEventListSchema,
  GameEventSchema,
  InputMsgSchema,
  ItemLocSchema,
  matchClientPayloadSchemas,
  MatchResultSchema,
  MatchSavedSchema,
  matchServerPayloadSchemas,
  MatchStartSchema,
  PLAYER_FLAG,
  SnapshotSchema,
  type GameEvent,
} from "./match";
import { roundTrip } from "./roundTrip";

const allEvents: GameEvent[] = [
  { e: "orderNew", id: 3, recipeId: "banh-mi" },
  { e: "orderServed", id: 3, slot: 1, base: 20, tip: 12, combo: 2, total: 44 },
  { e: "orderExpired", id: 4, penalty: 10 },
  { e: "dishRejected", slot: 0 },
  { e: "chopDone", itemId: 11 },
  { e: "cookDone", itemId: 12 },
  { e: "washDone", stationId: 8 },
  { e: "burnWarning", itemId: 12 },
  { e: "burnt", itemId: 12 },
  { e: "fireStart", stationId: 21 },
  { e: "fireOut", stationId: 21 },
  { e: "pickup", slot: 0, itemId: 5 },
  { e: "place", slot: 0, itemId: 5 },
  { e: "throw", slot: 2, itemId: 6 },
  { e: "catch", slot: 3, itemId: 6 },
  { e: "trash", slot: 1, itemId: 7 },
  { e: "interactRejected", slot: 1, reason: "out_of_range" },
  { e: "countdown", n: 3 },
  { e: "countdown", n: 0 },
  { e: "playerLeft", slot: 2 },
  { e: "playerBack", slot: 2 },
  { e: "knockedOut", slot: 1, x: 850, y: 512 },
  { e: "chefBack", slot: 1 },
  { e: "rumble" },
  { e: "emberLanded", x: 4, y: 6 },
  { e: "floorFireOut", x: 4, y: 6, sprayed: true },
  { e: "floorFireOut", x: 5, y: 6, sprayed: false },
];

describe("match payload round trips", () => {
  it("a keyframe snapshot survives JSON unchanged", () => {
    expect(roundTrip(SnapshotSchema, keyframe)).toEqual(keyframe);
  });

  it("a minimal delta snapshot survives JSON unchanged", () => {
    const delta = {
      tick: 183,
      full: false,
      ack: 45,
      timeLeft: 239.8,
      score: 0,
      combo: 1,
      players: [{ slot: 0, x: 251, y: 293, facing: 64, flags: 33 }],
    };
    expect(roundTrip(SnapshotSchema, delta)).toEqual(delta);
  });

  it("a keyframe with embers and fires survives JSON unchanged", () => {
    const erupting = {
      ...keyframe,
      env: [
        {
          id: "eruption",
          phase: 2,
          since: 1981,
          embers: [
            [3, 2, 2071],
            [9, 7, 2095],
          ],
          fires: [
            [5, 1, 0],
            [2, 4, 66],
          ],
        },
      ],
    };
    expect(roundTrip(SnapshotSchema, erupting)).toEqual(erupting);
  });

  it("a gangplank keeps its three fields, and no list is added to it", () => {
    const parsed = SnapshotSchema.parse(keyframe);
    expect(JSON.stringify(parsed.env)).toBe('[{"id":"gangplank","phase":0,"since":0}]');
  });

  it("match:start survives JSON unchanged", () => {
    expect(roundTrip(MatchStartSchema, matchStart)).toEqual(matchStart);
  });

  it("match:end survives JSON unchanged", () => {
    expect(roundTrip(MatchResultSchema, matchResult)).toEqual(matchResult);
  });

  it("match:saved survives JSON unchanged", () => {
    const saved = {
      matchId: MATCH_ID,
      personalBests: { [USER_A]: true, [USER_B]: false },
      openedStages: ["night-market"],
    };
    expect(roundTrip(MatchSavedSchema, saved)).toEqual(saved);
  });

  it.each(allEvents.map((event) => [event.e, event] as const))(
    "game event %s survives JSON unchanged",
    (_name, event) => {
      expect(roundTrip(GameEventSchema, event)).toEqual(event);
    },
  );

  it("match:events (a list) survives JSON unchanged", () => {
    expect(roundTrip(GameEventListSchema, allEvents)).toEqual(allEvents);
  });

  it.each([
    { seq: 0, mx: 0, my: 0, prep: false },
    { seq: 1234, mx: -1, my: 0.70710678, dash: true, interact: true, throw: true, prep: true },
  ])("input %o survives JSON unchanged", (input) => {
    expect(roundTrip(InputMsgSchema, input)).toEqual(input);
  });
});

describe("match payload rules", () => {
  it("rejects input with a non-finite or out-of-range move vector", () => {
    const input = { seq: 1, mx: 0, my: 0, prep: false };
    expect(InputMsgSchema.safeParse({ ...input, mx: Number.NaN }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ ...input, my: Number.POSITIVE_INFINITY }).success).toBe(
      false,
    );
    expect(InputMsgSchema.safeParse({ ...input, mx: 1.5 }).success).toBe(false);
  });

  it("rejects input with a negative or fractional seq, or press flags other than true", () => {
    const input = { seq: 1, mx: 0, my: 0, prep: false };
    expect(InputMsgSchema.safeParse({ ...input, seq: -1 }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ ...input, seq: 1.5 }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ ...input, dash: false }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ seq: 1, mx: 0, my: 0 }).success).toBe(false);
  });

  it("strips fields a client must never send, such as a position", () => {
    const parsed = InputMsgSchema.parse({ seq: 1, mx: 0, my: 0, prep: false, x: 500, y: 500 });
    expect(parsed).toEqual({ seq: 1, mx: 0, my: 0, prep: false });
  });

  it("rejects an unknown item location and an unknown game event", () => {
    expect(ItemLocSchema.safeParse({ t: "teleport", x: 1, y: 1 }).success).toBe(false);
    expect(GameEventSchema.safeParse({ e: "explode", itemId: 1 }).success).toBe(false);
    expect(GameEventSchema.safeParse({ e: "countdown", n: 4 }).success).toBe(false);
  });

  it("identifies washDone by the sink's station id, not an item id", () => {
    expect(GameEventSchema.safeParse({ e: "washDone", itemId: 13 }).success).toBe(false);
    expect(GameEventSchema.safeParse({ e: "washDone", stationId: 8 }).success).toBe(true);
  });

  it("rejects a snapshot facing outside 0–255 or a combo above 4", () => {
    const player = { slot: 0, x: 0, y: 0, facing: 256, flags: 0 };
    expect(SnapshotSchema.safeParse({ ...keyframe, players: [player] }).success).toBe(false);
    expect(SnapshotSchema.safeParse({ ...keyframe, combo: 5 }).success).toBe(false);
  });

  it("rejects a match result with stars above 3 or a player count outside 1–4", () => {
    expect(MatchResultSchema.safeParse({ ...matchResult, stars: 4 }).success).toBe(false);
    expect(MatchResultSchema.safeParse({ ...matchResult, playerCount: 0 }).success).toBe(false);
    expect(MatchResultSchema.safeParse({ ...matchResult, playerCount: 5 }).success).toBe(false);
  });

  it("accepts every player count from 1 to 4 in a match start and a result, and no other", () => {
    for (const playerCount of PLAYER_COUNTS) {
      expect(MatchResultSchema.safeParse({ ...matchResult, playerCount }).success).toBe(true);
      expect(MatchStartSchema.safeParse({ ...matchStart, playerCount }).success).toBe(true);
    }
    for (const playerCount of [0, 5]) {
      expect(MatchStartSchema.safeParse({ ...matchStart, playerCount }).success).toBe(false);
    }
  });

  it("rejects a match result player without a chefId or with an invalid one", () => {
    const [first, ...rest] = matchResult.players;
    const withoutChef = { userId: first!.userId, slot: first!.slot, stats: first!.stats };
    expect(
      MatchResultSchema.safeParse({ ...matchResult, players: [withoutChef, ...rest] }).success,
    ).toBe(false);
    expect(
      MatchResultSchema.safeParse({
        ...matchResult,
        players: [{ ...first, chefId: "Not A Chef!" }, ...rest],
      }).success,
    ).toBe(false);
  });

  it("requires exactly three ascending star thresholds in a difficulty profile", () => {
    const two = { ...matchStart.profile, starThresholds: [60, 120] };
    expect(DifficultyProfileSchema.safeParse(two).success).toBe(false);
    const notAscending = { ...matchStart.profile, starThresholds: [60, 180, 120] };
    expect(DifficultyProfileSchema.safeParse(notAscending).success).toBe(false);
  });

  it("rejects a gangplank env state with a negative phase or start tick", () => {
    const env = [{ id: "gangplank", phase: -1, since: 0 }];
    expect(SnapshotSchema.safeParse({ ...keyframe, env }).success).toBe(false);
    const env2 = [{ id: "gangplank", phase: 1, since: -5 }];
    expect(SnapshotSchema.safeParse({ ...keyframe, env: env2 }).success).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a negative tile", { embers: [[-1, 2, 90]] }],
    ["a fractional tile", { fires: [[1.5, 2, 0]] }],
    ["a fractional tick", { embers: [[1, 2, 90.5]] }],
    ["two numbers", { embers: [[1, 2]] }],
    ["four numbers", { fires: [[1, 2, 3, 4]] }],
    ["a progress over 100", { fires: [[1, 2, 101]] }],
    ["41 embers", { embers: Array.from({ length: 41 }, () => [1, 2, 90]) }],
    ["41 fires", { fires: Array.from({ length: 41 }, () => [1, 2, 0]) }],
  ])("rejects an eruption env state with %s", (_name, extra) => {
    const env = [{ id: "eruption", phase: 2, since: 60, ...extra }];
    expect(SnapshotSchema.safeParse({ ...keyframe, env }).success).toBe(false);
  });

  it("accepts 40 embers and 40 fires", () => {
    const list = Array.from({ length: 40 }, (_, i) => [i, 2, 90]);
    const env = [{ id: "eruption", phase: 2, since: 60, embers: list, fires: list }];
    expect(SnapshotSchema.safeParse({ ...keyframe, env }).success).toBe(true);
  });

  it("rejects the new events with a wrong field", () => {
    for (const bad of [
      { e: "knockedOut", slot: 4, x: 1, y: 1 },
      { e: "knockedOut", slot: 1, x: 1.5, y: 1 },
      { e: "chefBack" },
      { e: "emberLanded", x: -1, y: 2 },
      { e: "floorFireOut", x: 1, y: 2 },
    ]) {
      expect(GameEventSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("says that a chef is out with bit 6", () => {
    expect(PLAYER_FLAG.out).toBe(64);
  });

  it("has distinct single-bit player flags", () => {
    const bits = Object.values(PLAYER_FLAG);
    expect(new Set(bits).size).toBe(bits.length);
    for (const bit of bits) {
      expect(bit & (bit - 1)).toBe(0);
    }
  });

  it("has a payload schema for every match event", () => {
    expect(Object.keys(matchServerPayloadSchemas).sort()).toEqual(
      ["match:end", "match:events", "match:saved", "match:snap", "match:start"].sort(),
    );
    expect(Object.keys(matchClientPayloadSchemas)).toEqual(["match:input"]);
  });
});
