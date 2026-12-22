import { z } from "zod";
import { describe, expect, it } from "vitest";
import { MATCH_ID, USER_A, USER_B } from "./fixtures";
import {
  API_ERROR_CODES,
  ApiErrorSchema,
  DEFAULT_SETTINGS,
  HealthResponseSchema,
  LoginRequestSchema,
  MatchHistoryQuerySchema,
  MatchHistoryEntrySchema,
  MatchHistoryResponseSchema,
  PasswordResetConfirmRequestSchema,
  PasswordResetRequestResponseSchema,
  PasswordResetRequestSchema,
  PasswordResetVerifyRequestSchema,
  PasswordResetVerifyResponseSchema,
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
import { issuesToFieldErrors } from "../validation";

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
  keyBindings: { moveUp: ["KeyW", "ArrowUp"], interact: ["KeyE"], dash: ["ShiftLeft"] },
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
        openStages: ["starter-kitchen", "night-market"],
      },
    ],
    ["PasswordResetRequest", PasswordResetRequestSchema, { email: "a@b.co", language: "vi" }],
    ["PasswordResetRequestResponse", PasswordResetRequestResponseSchema, {}],
    [
      "PasswordResetVerifyRequest",
      PasswordResetVerifyRequestSchema,
      { email: "a@b.co", code: "012345" },
    ],
    ["PasswordResetVerifyResponse", PasswordResetVerifyResponseSchema, { resetToken: "a-Token_1" }],
    [
      "PasswordResetConfirmRequest",
      PasswordResetConfirmRequestSchema,
      { resetToken: "a-Token_1", newPassword: "correct horse" },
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
      UpdateSettingsRequestSchema.safeParse({ ...settings, keyBindings: { fly: ["KeyF"] } })
        .success,
    ).toBe(false);
  });

  it("accepts a history entry of 1 to 4 players and no other count", () => {
    const [entry] = history.matches;
    for (const playerCount of [1, 2, 3, 4]) {
      expect(MatchHistoryEntrySchema.safeParse({ ...entry, playerCount }).success).toBe(true);
    }
    for (const playerCount of [0, 5]) {
      expect(MatchHistoryEntrySchema.safeParse({ ...entry, playerCount }).success).toBe(false);
    }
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

const errorsOf = (schema: z.ZodType, v: unknown) => {
  const r = schema.safeParse(v);
  return r.success ? null : issuesToFieldErrors(r.error.issues);
};
const issuePaths = (schema: z.ZodType, v: unknown) => {
  const r = schema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.path[0]);
};

describe("RegisterRequestSchema", () => {
  it("reports each field", () => {
    expect(errorsOf(RegisterRequestSchema, { username: "ab", email: "x", password: "ab" })).toEqual(
      {
        username: "too_short",
        email: "invalid_format",
        password: "too_short",
      },
    );
  });
  it("rejects extra keys and wrong types", () => {
    const ok = { username: "chef_bob", email: "a@b.io", password: "zq8!kd2x" };
    expect(RegisterRequestSchema.parse({ ...ok, email: " A@B.io " }).email).toBe("a@b.io");
    expect(errorsOf(RegisterRequestSchema, { ...ok, isAdmin: true })).toEqual({ _form: "invalid" });
    expect(errorsOf(RegisterRequestSchema, { ...ok, username: 5 })).toEqual({
      username: "invalid",
    });
  });
});

describe("LoginRequestSchema", () => {
  it("does not apply registration rules", () => {
    expect(LoginRequestSchema.parse({ identifier: " x ", password: "p" })).toEqual({
      identifier: "x",
      password: "p",
    });
    expect(LoginRequestSchema.safeParse({ identifier: "  ", password: "p" }).success).toBe(false);
    expect(LoginRequestSchema.safeParse({ identifier: "x", password: "" }).success).toBe(false);
  });
});

describe("UpdateProfileRequestSchema", () => {
  it("needs a key and normalizes the display name", () => {
    expect(errorsOf(UpdateProfileRequestSchema, {})).toEqual({ _form: "required" });
    expect(UpdateProfileRequestSchema.parse({ displayName: "  Zed  " })).toEqual({
      displayName: "Zed",
    });
    expect(UpdateProfileRequestSchema.safeParse({ chefId: "" }).success).toBe(false);
  });
});

describe("UpdateSettingsRequestSchema", () => {
  const withBindings = (keyBindings: unknown) => ({ ...DEFAULT_SETTINGS, keyBindings });
  it("accepts the defaults and two keys per action", () => {
    expect(UpdateSettingsRequestSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(
      UpdateSettingsRequestSchema.safeParse(withBindings({ moveUp: ["KeyW", "ArrowUp"] })).success,
    ).toBe(true);
  });
  it.each([
    [
      "master 1.5",
      { ...DEFAULT_SETTINGS, audio: { ...DEFAULT_SETTINGS.audio, master: 1.5 } },
      "audio",
    ],
    ["language fr", { ...DEFAULT_SETTINGS, language: "fr" }, "language"],
    ["three keys", withBindings({ moveUp: ["KeyW", "KeyA", "KeyD"] }), "keyBindings"],
    ["no keys", withBindings({ moveUp: [] }), "keyBindings"],
    ["single string", withBindings({ moveUp: "KeyW" }), "keyBindings"],
    ["bad code", withBindings({ moveUp: ["Key W"] }), "keyBindings"],
    ["unknown action", withBindings({ fly: ["KeyF"] }), "keyBindings"],
    ["no graphics", { audio: DEFAULT_SETTINGS.audio, keyBindings: {}, language: "en" }, "graphics"],
    ["extra key", { ...DEFAULT_SETTINGS, theme: "x" }, undefined],
  ])("rejects %s", (_name, value, path) => {
    expect(issuePaths(UpdateSettingsRequestSchema, value)).toContain(path);
  });
});

describe("MatchHistoryQuerySchema", () => {
  it("defaults and coerces", () => {
    expect(MatchHistoryQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(MatchHistoryQuerySchema.parse({ limit: "5" })).toEqual({ limit: 5 });
  });
  it.each([{ limit: "0" }, { limit: "51" }, { userId: "x" }, { cursor: "a".repeat(201) }])(
    "rejects %j",
    (value) => {
      expect(MatchHistoryQuerySchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("password reset bodies", () => {
  const verify = { email: "alice@example.com", code: "012345" };
  const confirm = { resetToken: "a-Token_1", newPassword: "correct horse" };

  it("normalises the address and the code", () => {
    expect(
      PasswordResetRequestSchema.parse({ email: " Alice@Example.com ", language: "en" }),
    ).toEqual({ email: "alice@example.com", language: "en" });
    expect(
      PasswordResetVerifyRequestSchema.parse({ email: "ALICE@example.com", code: " 012345 " }),
    ).toEqual(verify);
    expect(PasswordResetConfirmRequestSchema.parse(confirm)).toEqual(confirm);
  });

  it.each([
    [{ email: "nope", language: "en" }, { email: "invalid_format" }],
    [{ email: "", language: "en" }, { email: "required" }],
    [{ email: "a@b.co\r\nBcc: c@d.co", language: "en" }, { email: "invalid_format" }],
    [{ email: "a@b.co,c@d.co", language: "en" }, { email: "invalid_format" }],
    [{ email: "a@b.co", language: "fr" }, { language: "invalid" }],
    [{ email: "a@b.co" }, { language: "invalid" }],
    [{ email: "a@b.co", language: "en", extra: 1 }, { _form: "invalid" }],
  ])("refuses the request %j", (body, errors) => {
    expect(errorsOf(PasswordResetRequestSchema, body)).toEqual(errors);
  });

  it.each([
    [{ code: "" }, { code: "required" }],
    [{ code: "12345" }, { code: "invalid_format" }],
    [{ code: "1234567" }, { code: "invalid_format" }],
    [{ code: "12a456" }, { code: "invalid_format" }],
    [{ code: "١٢٣٤٥٦" }, { code: "invalid_format" }],
    [{ code: 123456 }, { code: "invalid" }],
    [{ email: "nope" }, { email: "invalid_format" }],
    [{ newPassword: "correct horse" }, { _form: "invalid" }],
  ])("refuses the verification with %j", (change, errors) => {
    expect(errorsOf(PasswordResetVerifyRequestSchema, { ...verify, ...change })).toEqual(errors);
  });

  it.each([
    [{ resetToken: "" }, { resetToken: "invalid" }],
    [{ resetToken: "t".repeat(129) }, { resetToken: "invalid" }],
    [{ resetToken: undefined }, { resetToken: "invalid" }],
    [{ email: "alice@example.com", code: "012345" }, { _form: "invalid" }],
    [{ newPassword: "" }, { newPassword: "required" }],
    [{ newPassword: "short" }, { newPassword: "too_short" }],
    [{ newPassword: "p".repeat(129) }, { newPassword: "too_long" }],
    [{ newPassword: "password123" }, { newPassword: "too_common" }],
  ])("refuses the confirmation with %j", (change, errors) => {
    expect(errorsOf(PasswordResetConfirmRequestSchema, { ...confirm, ...change })).toEqual(errors);
  });
});

describe("API_ERROR_CODES", () => {
  it("lists every code the server can answer with", () => {
    expect([...API_ERROR_CODES]).toEqual([
      "validation",
      "username_taken",
      "email_taken",
      "invalid_credentials",
      "too_many_attempts",
      "invalid_reset_code",
      "email_not_found",
      "mail_unavailable",
      "mail_busy",
      "unauthorized",
      "forbidden_origin",
      "payload_too_large",
      "not_found",
      "internal_error",
    ]);
  });
});
