import {
  ApiErrorSchema,
  MatchHistoryResponseSchema,
  PasswordResetRequestResponseSchema,
  PasswordResetVerifyResponseSchema,
  ProfileResponseSchema,
  SettingsResponseSchema,
  UpdateProfileResponseSchema,
  UserResponseSchema,
  type LoginRequest,
  type MatchHistoryQuery,
  type MatchHistoryResponse,
  type PasswordResetConfirmRequest,
  type PasswordResetRequest,
  type PasswordResetRequestResponse,
  type PasswordResetVerifyRequest,
  type PasswordResetVerifyResponse,
  type ProfileResponse,
  type RegisterRequest,
  type SettingsDto,
  type SettingsResponse,
  type UpdateProfileRequest,
  type UpdateProfileResponse,
  type UserResponse,
} from "./protocol";

/** A request's outcome. Failures never throw: `code` is the server's error code, "network" or "unknown". */
export type ApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      code: string;
      fields: Readonly<Record<string, string>>;
      /** Seconds to wait, from a numeric `Retry-After` header (429). */
      retryAfterSeconds?: number;
    };

export interface ApiClient {
  register(body: RegisterRequest): Promise<ApiResult<UserResponse>>;
  login(body: LoginRequest): Promise<ApiResult<UserResponse>>;
  logout(): Promise<ApiResult<null>>;
  me(): Promise<ApiResult<UserResponse>>;
  requestPasswordReset(
    body: PasswordResetRequest,
  ): Promise<ApiResult<PasswordResetRequestResponse>>;
  verifyPasswordReset(
    body: PasswordResetVerifyRequest,
  ): Promise<ApiResult<PasswordResetVerifyResponse>>;
  confirmPasswordReset(body: PasswordResetConfirmRequest): Promise<ApiResult<null>>;
  getProfile(): Promise<ApiResult<ProfileResponse>>;
  patchProfile(body: UpdateProfileRequest): Promise<ApiResult<UpdateProfileResponse>>;
  getSettings(): Promise<ApiResult<SettingsResponse>>;
  /** `keepalive` lets the request finish after the page is gone (a save made as it unloads). */
  putSettings(settings: SettingsDto, keepalive?: boolean): Promise<ApiResult<SettingsResponse>>;
  listMatches(query?: Partial<MatchHistoryQuery>): Promise<ApiResult<MatchHistoryResponse>>;
}

interface Schema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false };
}

let unauthorizedHandler: (() => void) | null = null;

/** Called on a 401 from any route except login, register, password reset and the "me" check. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

function retryAfter(response: Response): { retryAfterSeconds: number } | Record<string, never> {
  const raw = response.headers.get("retry-after")?.trim() ?? "";
  if (!/^\d+(\.\d+)?$/.test(raw)) return {};
  return { retryAfterSeconds: Number(raw) };
}

function failure(
  status: number,
  code: string,
  fields: Record<string, string> = {},
): ApiResult<never> {
  return { ok: false, status, code, fields };
}

export function createApiClient(fetchImpl?: typeof fetch, base = ""): ApiClient {
  // Resolved at call time so a stubbed global fetch is honoured.
  const doFetch: typeof fetch = (input, init) => (fetchImpl ?? globalThis.fetch)(input, init);

  async function request<T>(
    method: string,
    path: string,
    schema: Schema<T> | null,
    body?: unknown,
    notifyUnauthorized = true,
    keepalive = false,
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, {
        method,
        headers,
        credentials: "same-origin",
        ...(keepalive ? { keepalive: true } : {}),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      return failure(0, "network");
    }

    let json: unknown;
    if (response.status !== 204) {
      try {
        json = await response.json();
      } catch {
        json = undefined;
      }
    }

    if (!response.ok) {
      if (response.status === 401 && notifyUnauthorized) unauthorizedHandler?.();
      const extra = retryAfter(response);
      const parsed = ApiErrorSchema.safeParse(json);
      if (!parsed.success) return { ...failure(response.status, "unknown"), ...extra };
      const { code, fields } = parsed.data.error;
      return { ...failure(response.status, code, fields ?? {}), ...extra };
    }
    if (schema === null) return { ok: true, data: null as T };
    const parsed = schema.safeParse(json);
    if (!parsed.success) return failure(response.status, "unknown");
    return { ok: true, data: parsed.data };
  }

  return {
    register: (b) => request("POST", "/api/auth/register", UserResponseSchema, b, false),
    login: (b) => request("POST", "/api/auth/login", UserResponseSchema, b, false),
    logout: () => request<null>("POST", "/api/auth/logout", null),
    me: () => request("GET", "/api/auth/me", UserResponseSchema, undefined, false),
    requestPasswordReset: (b) =>
      request(
        "POST",
        "/api/auth/password-reset/request",
        PasswordResetRequestResponseSchema,
        b,
        false,
      ),
    verifyPasswordReset: (b) =>
      request(
        "POST",
        "/api/auth/password-reset/verify",
        PasswordResetVerifyResponseSchema,
        b,
        false,
      ),
    confirmPasswordReset: (b) =>
      request<null>("POST", "/api/auth/password-reset/confirm", null, b, false),
    getProfile: () => request("GET", "/api/profile", ProfileResponseSchema),
    patchProfile: (b) => request("PATCH", "/api/profile", UpdateProfileResponseSchema, b),
    getSettings: () => request("GET", "/api/settings", SettingsResponseSchema),
    putSettings: (s, keepalive) =>
      request("PUT", "/api/settings", SettingsResponseSchema, s, true, keepalive),
    listMatches: (q = {}) => {
      const params = new URLSearchParams();
      if (q.cursor !== undefined) params.set("cursor", q.cursor);
      if (q.limit !== undefined) params.set("limit", String(q.limit));
      const qs = params.toString();
      return request("GET", `/api/matches${qs === "" ? "" : `?${qs}`}`, MatchHistoryResponseSchema);
    },
  };
}

export const api: ApiClient = createApiClient();
