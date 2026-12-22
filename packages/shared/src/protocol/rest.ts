import { z } from "zod";
import { MAX_PLAYERS, MIN_PLAYERS } from "../constants";
import {
  chefIdSchema,
  displayNameSchema,
  emailSchema,
  levelIdSchema,
  checkPassword,
  LOGIN_FIELD_MAX,
  RESET_TOKEN_MAX,
  resetCodeSchema,
  savedDisplayNameSchema,
  usernameSchema,
  uuidSchema,
} from "../validation";
import { PlayerMatchStatsSchema, StarsSchema, type PlayerMatchStats, type Stars } from "./match";

// REST API DTOs (network-protocol.md §1). Every route takes and returns JSON.

// ---------------------------------------------------------------- errors

/** Error codes named in network-protocol.md §1. `code` stays a string so new codes can be added. */
export const API_ERROR_CODES = [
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
] as const;
export type KnownApiErrorCode = (typeof API_ERROR_CODES)[number];

/** The one error shape: `{ error: { code, message, fields? } }`. `fields` maps a field to a code. */
export interface ApiError {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}
export const ApiErrorSchema: z.ZodType<ApiError> = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});

// ---------------------------------------------------------------- language

export const LANGUAGES = ["en", "vi"] as const;
export type Language = (typeof LANGUAGES)[number];

// ---------------------------------------------------------------- user

/** The public view of an account. Never contains another player's email or any hash. */
export interface UserDto {
  id: string;
  username: string;
  displayName: string;
  chefId: string;
}
export const UserDtoSchema: z.ZodType<UserDto> = z.object({
  id: uuidSchema,
  username: usernameSchema,
  displayName: savedDisplayNameSchema,
  chefId: chefIdSchema,
});

/** `{ user }`: the success body of register, login and me. */
export interface UserResponse {
  user: UserDto;
}
export const UserResponseSchema: z.ZodType<UserResponse> = z.object({ user: UserDtoSchema });

// ---------------------------------------------------------------- auth

/** POST /api/auth/register */
export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}
export const RegisterRequestSchema: z.ZodType<RegisterRequest> = z
  .strictObject({ username: usernameSchema, email: emailSchema, password: z.string() })
  .superRefine((body, ctx) => {
    const code = checkPassword(body.password, body.username);
    if (code !== null) ctx.addIssue({ code: "custom", message: code, path: ["password"] });
  });

/** POST /api/auth/login. `identifier` is a username or an email. */
export interface LoginRequest {
  identifier: string;
  password: string;
}
export const LoginRequestSchema: z.ZodType<LoginRequest> = z.strictObject({
  identifier: z.string().trim().min(1).max(LOGIN_FIELD_MAX),
  password: z.string().min(1).max(LOGIN_FIELD_MAX),
});

/**
 * POST /api/auth/password-reset/request. `language` is the page's language, used for the mail.
 * 202 when the mail with the code is on its way; 404 `email_not_found` without an account.
 */
export interface PasswordResetRequest {
  email: string;
  language: Language;
}
export const PasswordResetRequestSchema: z.ZodType<PasswordResetRequest> = z.strictObject({
  email: emailSchema,
  language: z.enum(LANGUAGES),
});

/** The empty body of the 202 answer. */
export type PasswordResetRequestResponse = Record<string, never>;
export const PasswordResetRequestResponseSchema: z.ZodType<PasswordResetRequestResponse> =
  z.strictObject({});

/** POST /api/auth/password-reset/verify: exchanges the mailed code for a reset token, once. */
export interface PasswordResetVerifyRequest {
  email: string;
  code: string;
}
export const PasswordResetVerifyRequestSchema: z.ZodType<PasswordResetVerifyRequest> =
  z.strictObject({ email: emailSchema, code: resetCodeSchema });

/** An opaque secret: keep it in memory only, never in a URL or a log. */
const resetTokenSchema = z.string().min(1).max(RESET_TOKEN_MAX);

export interface PasswordResetVerifyResponse {
  resetToken: string;
}
export const PasswordResetVerifyResponseSchema: z.ZodType<PasswordResetVerifyResponse> = z.object({
  resetToken: resetTokenSchema,
});

/**
 * POST /api/auth/password-reset/confirm (204 on success). The username is not known here, so only
 * the server can find `same_as_username`: it answers 400 `validation` with `fields.newPassword`.
 */
export interface PasswordResetConfirmRequest {
  resetToken: string;
  newPassword: string;
}
export const PasswordResetConfirmRequestSchema: z.ZodType<PasswordResetConfirmRequest> = z
  .strictObject({ resetToken: resetTokenSchema, newPassword: z.string() })
  .superRefine((body, ctx) => {
    const code = checkPassword(body.newPassword, "");
    if (code !== null) ctx.addIssue({ code: "custom", message: code, path: ["newPassword"] });
  });

// ---------------------------------------------------------------- profile

/** A player's profile and lifetime statistics. */
export interface ProfileDto {
  userId: string;
  username: string;
  displayName: string;
  chefId: string;
  matchesPlayed: number;
  ordersCompleted: number;
  ordersFailed: number;
  totalScore: number;
  bestScore: number;
  totalStars: number;
}
const count = z.number().int().min(0);
export const ProfileDtoSchema: z.ZodType<ProfileDto> = z.object({
  userId: uuidSchema,
  username: usernameSchema,
  displayName: savedDisplayNameSchema,
  chefId: chefIdSchema,
  matchesPlayed: count,
  ordersCompleted: count,
  ordersFailed: count,
  totalScore: count,
  bestScore: count,
  totalStars: count,
});

/** A player's best result on one level. */
export interface LevelProgressDto {
  levelId: string;
  bestScore: number;
  bestStars: Stars;
  matchesCompleted: number;
}
export const LevelProgressDtoSchema: z.ZodType<LevelProgressDto> = z.object({
  levelId: levelIdSchema,
  bestScore: count,
  bestStars: StarsSchema,
  matchesCompleted: count,
});

/** GET /api/profile */
export interface ProfileResponse {
  profile: ProfileDto;
  levelProgress: LevelProgressDto[];
  /** The campaign stages this player may host, in campaign order. */
  openStages: string[];
}
export const ProfileResponseSchema: z.ZodType<ProfileResponse> = z.object({
  profile: ProfileDtoSchema,
  levelProgress: z.array(LevelProgressDtoSchema),
  openStages: z.array(levelIdSchema),
});

/** PATCH /api/profile. At least one field must be present. */
export interface UpdateProfileRequest {
  displayName?: string;
  chefId?: string;
}
export const UpdateProfileRequestSchema: z.ZodType<UpdateProfileRequest> = z
  .strictObject({
    displayName: displayNameSchema.optional(),
    chefId: chefIdSchema.optional(),
  })
  .superRefine((body, ctx) => {
    if (body.displayName === undefined && body.chefId === undefined) {
      ctx.addIssue({ code: "custom", message: "required", path: [] });
    }
  });

/** PATCH /api/profile success body. */
export interface UpdateProfileResponse {
  profile: ProfileDto;
}
export const UpdateProfileResponseSchema: z.ZodType<UpdateProfileResponse> = z.object({
  profile: ProfileDtoSchema,
});

// ---------------------------------------------------------------- settings

/** The rebindable actions (game-design.md §2). */
export const KEY_ACTIONS = [
  "moveUp",
  "moveDown",
  "moveLeft",
  "moveRight",
  "interact",
  "prepare",
  "dash",
  "throw",
  "settings",
] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];

export const GRAPHICS_QUALITIES = ["low", "medium", "high"] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

/**
 * Per-account settings. `keyBindings` maps an action to one or two `KeyboardEvent.code` values
 * (such as `["KeyW", "ArrowUp"]`); a missing action uses its default keys.
 */
export interface SettingsDto {
  audio: { master: number; music: number; sfx: number };
  graphics: { quality: GraphicsQuality };
  keyBindings: Partial<Record<KeyAction, string[]>>;
  language: Language;
}
const volume = z.number().min(0).max(1);
const keyCode = z.string().regex(/^[A-Za-z0-9]{1,32}$/);
export const SettingsDtoSchema: z.ZodType<SettingsDto> = z.strictObject({
  audio: z.strictObject({ master: volume, music: volume, sfx: volume }),
  graphics: z.strictObject({ quality: z.enum(GRAPHICS_QUALITIES) }),
  keyBindings: z.partialRecord(z.enum(KEY_ACTIONS), z.array(keyCode).min(1).max(2)),
  language: z.enum(LANGUAGES),
});

export const DEFAULT_SETTINGS: SettingsDto = {
  audio: { master: 0.8, music: 0.6, sfx: 0.9 },
  graphics: { quality: "medium" },
  keyBindings: {},
  language: "en",
};

/** PUT /api/settings replaces all settings. */
export type UpdateSettingsRequest = SettingsDto;
export const UpdateSettingsRequestSchema: z.ZodType<UpdateSettingsRequest> = SettingsDtoSchema;

/** GET and PUT /api/settings success body. */
export interface SettingsResponse {
  settings: SettingsDto;
}
export const SettingsResponseSchema: z.ZodType<SettingsResponse> = z.object({
  settings: SettingsDtoSchema,
});

// ---------------------------------------------------------------- match history

export const MATCH_HISTORY_DEFAULT_LIMIT = 20;
export const MATCH_HISTORY_MAX_LIMIT = 50;

/** GET /api/matches?cursor=&limit= (query strings, so `limit` is coerced from text). */
export interface MatchHistoryQuery {
  cursor?: string;
  limit: number;
}
export const MatchHistoryQuerySchema: z.ZodType<MatchHistoryQuery, unknown> = z.strictObject({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MATCH_HISTORY_MAX_LIMIT)
    .default(MATCH_HISTORY_DEFAULT_LIMIT),
});

/** One finished match, as seen by the player who asks. Times are ISO 8601 strings. */
export interface MatchHistoryEntry {
  matchId: string;
  levelId: string;
  playerCount: number;
  startedAt: string;
  endedAt: string;
  finalScore: number;
  stars: Stars;
  ordersCompleted: number;
  ordersFailed: number;
  tipsTotal: number;
  bestCombo: number;
  /** The asking player's own slot, chef, stats and personal-best flag. */
  slot: number;
  chefId: string;
  personalBest: boolean;
  stats: PlayerMatchStats;
  /** Everyone who started the match, by slot. */
  players: { userId: string; displayName: string; slot: number; chefId: string }[];
}
const slotNumber = z.number().int().min(0).max(3);
export const MatchHistoryEntrySchema: z.ZodType<MatchHistoryEntry> = z.object({
  matchId: uuidSchema,
  levelId: levelIdSchema,
  playerCount: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  finalScore: count,
  stars: StarsSchema,
  ordersCompleted: count,
  ordersFailed: count,
  tipsTotal: count,
  bestCombo: z.number().int().min(1),
  slot: slotNumber,
  chefId: chefIdSchema,
  personalBest: z.boolean(),
  stats: PlayerMatchStatsSchema,
  players: z.array(
    z.object({
      userId: uuidSchema,
      displayName: savedDisplayNameSchema,
      slot: slotNumber,
      chefId: chefIdSchema,
    }),
  ),
});

/** GET /api/matches success body. `nextCursor` is null on the last page. */
export interface MatchHistoryResponse {
  matches: MatchHistoryEntry[];
  nextCursor: string | null;
}
export const MatchHistoryResponseSchema: z.ZodType<MatchHistoryResponse> = z.object({
  matches: z.array(MatchHistoryEntrySchema),
  nextCursor: z.string().min(1).nullable(),
});

// ---------------------------------------------------------------- health

/** GET /api/health */
export interface HealthResponse {
  ok: true;
}
export const HealthResponseSchema: z.ZodType<HealthResponse> = z.object({ ok: z.literal(true) });
