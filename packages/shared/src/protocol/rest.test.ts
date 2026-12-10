import { describe, expect, it } from "vitest";
import { MATCH_ID, USER_A, USER_B } from "./fixtures";
import {
  ApiErrorSchema,
  HealthResponseSchema,
  LoginRequestSchema,
  MatchHistoryQuerySchema,
  MatchHistoryResponseSchema,
  ProfileResponseSchema,
  RegisterRequestSchema,
  SettingsResponseSchema,
  UpdateProfileRequestSchema,
  UpdateProfileResponseSchema,
  UpdateSettingsRequestSchema,
  UserResponseSchema,
  type MatchHistoryResponse,
  type ProfileDto,
  type SettingsDto,
} from "./rest";
import { roundTrip } from "./roundTrip";

const user = { id: USER_A, username: "Alice_01", displayName: "Alice", chefId: "tomato" };

const profile: ProfileDto = {
  userId: USER_A,
  username: "Alice_01",
  displayName: "Alice",
  chefId: "tomato",
  matchesPlayed: 12,
  ordersCompleted: 70,
  ordersFailed: 9,
  totalScore: 1450,
  bestScore: 212,
  totalStars: 5,
};

const settings: SettingsDto = {
  audio: { master: 0.8, music: 0.6, sfx: 0.9 },
  graphics: { quality: "medium" },
  keyBindings: { moveUp: "KeyW", interact: "KeyE", dash: "ShiftLeft" },
  language: "vi",
};

const history: MatchHistoryResponse = {
  matches: [
    {
      matchId: MATCH_ID,
      levelId: "starter-kitchen",
      playerCount: 2,
      startedAt: "2026-12-01T19:00:00.000Z",
      endedAt: "2026-12-01T19:04:03.250Z",
      finalScore: 134,
      stars: 2,
      ordersCompleted: 6,
      ordersFailed: 1,
      tipsTotal: 44,
      bestCombo: 3,
      slot: 0,
      chefId: "tomato",
      personalBest: true,
      stats: {
        ordersDelivered: 4,
        itemsChopped: 9,
        itemsCooked: 5,
        dishesWashed: 2,
        itemsThrown: 1,
      },
      players: [
        { userId: USER_A, displayName: "Alice", slot: 0, chefId: "tomato" },
        { userId: USER_B, displayName: "Bình", slot: 1, chefId: "basil" },
      ],
    },
  ],
  nextCursor: "eyJlbmRlZEF0IjoiMjAyNi0xMi0wMSJ9",
};

describe("REST DTO round trips", () => {
  it.each([
    ["ApiError", ApiErrorSchema, { error: { code: "validation", message: "Check the form." } }],
    [
      "ApiError with fields",
      ApiErrorSchema,
      { error: { code: "validation", message: "Check the form.", fields: { username: "taken" } } },
    ],
    ["UserResponse", UserResponseSchema, { user }],
    [
      "RegisterRequest",
      RegisterRequestSchema,
      { username: "Alice_01", email: "alice@example.com", password: "correct horse" },
    ],
    ["LoginRequest", LoginRequestSchema, { identifier: "Alice_01", password: "correct horse" }],
    [
      "ProfileResponse",
      ProfileResponseSchema,
      {
        profile,
        levelProgress: [
          { levelId: "starter-kitchen", bestScore: 212, bestStars: 3, matchesCompleted: 8 },
        ],
      },
    ],
    ["UpdateProfileRequest", UpdateProfileRequestSchema, { displayName: "Ali", chefId: "mango" }],
    ["UpdateProfileResponse", UpdateProfileResponseSchema, { profile }],
    ["UpdateSettingsRequest", UpdateSettingsRequestSchema, settings],
    ["SettingsResponse", SettingsResponseSchema, { settings }],
    ["MatchHistoryResponse", MatchHistoryResponseSchema, history],
    [
      "MatchHistoryResponse, last page",
      MatchHistoryResponseSchema,
      { matches: [], nextCursor: null },
    ],
    ["HealthResponse", HealthResponseSchema, { ok: true }],
  ] as const)("%s survives JSON unchanged", (_name, schema, value) => {
    expect(roundTrip(schema, value)).toEqual(value);
  });
});

describe("REST DTO rules", () => {
  it("normalises the register email", () => {
    const body = { username: "Alice_01", email: " Alice@Example.com", password: "correct horse" };
    expect(RegisterRequestSchema.parse(body).email).toBe("alice@example.com");
  });

  it("rejects a register body with a bad username, email or password", () => {
    const good = { username: "Alice_01", email: "alice@example.com", password: "correct horse" };
    expect(RegisterRequestSchema.safeParse({ ...good, username: "a" }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...good, email: "nope" }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...good, password: "short" }).success).toBe(false);
  });

  it("rejects an empty login identifier or password", () => {
    expect(LoginRequestSchema.safeParse({ identifier: " ", password: "x" }).success).toBe(false);
    expect(LoginRequestSchema.safeParse({ identifier: "alice", password: "" }).success).toBe(false);
  });

  it("requires at least one field in a profile update", () => {
    expect(UpdateProfileRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateProfileRequestSchema.safeParse({ chefId: "basil" }).success).toBe(true);
  });

  it("rejects out-of-range settings", () => {
    expect(
      UpdateSettingsRequestSchema.safeParse({ ...settings, audio: { ...settings.audio, sfx: 1.5 } })
        .success,
    ).toBe(false);
    expect(
      UpdateSettingsRequestSchema.safeParse({ ...settings, graphics: { quality: "ultra" } })
        .success,
    ).toBe(false);
    expect(UpdateSettingsRequestSchema.safeParse({ ...settings, language: "fr" }).success).toBe(
      false,
    );
    expect(
      UpdateSettingsRequestSchema.safeParse({ ...settings, keyBindings: { fly: "KeyF" } }).success,
    ).toBe(false);
  });

  it("reads the history query from strings, with a default limit of 20", () => {
    expect(MatchHistoryQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(MatchHistoryQuerySchema.parse({ cursor: "abc", limit: "5" })).toEqual({
      cursor: "abc",
      limit: 5,
    });
    expect(MatchHistoryQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(MatchHistoryQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
  });

  it("only accepts { ok: true } as a health response", () => {
    expect(HealthResponseSchema.safeParse({ ok: false }).success).toBe(false);
  });
});
