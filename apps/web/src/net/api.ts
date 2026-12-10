import {
  ApiErrorSchema,
  MatchHistoryResponseSchema,
  ProfileResponseSchema,
  SettingsResponseSchema,
  UpdateProfileResponseSchema,
  UserResponseSchema,
  type LoginRequest,
  type MatchHistoryQuery,
  type MatchHistoryResponse,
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
  | { ok: false; status: number; code: string; fields: Readonly<Record<string, string>> };

export interface ApiClient {
  register(body: RegisterRequest): Promise<ApiResult<UserResponse>>;
  login(body: LoginRequest): Promise<ApiResult<UserResponse>>;
  logout(): Promise<ApiResult<null>>;
  me(): Promise<ApiResult<UserResponse>>;
  getProfile(): Promise<ApiResult<ProfileResponse>>;
  patchProfile(body: UpdateProfileRequest): Promise<ApiResult<UpdateProfileResponse>>;
  getSettings(): Promise<ApiResult<SettingsResponse>>;
  putSettings(settings: SettingsDto): Promise<ApiResult<SettingsResponse>>;
  listMatches(query?: Partial<MatchHistoryQuery>): Promise<ApiResult<MatchHistoryResponse>>;
}

interface Schema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false };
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
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, {
        method,
        headers,
        credentials: "same-origin",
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
      const parsed = ApiErrorSchema.safeParse(json);
      if (!parsed.success) return failure(response.status, "unknown");
      const { code, fields } = parsed.data.error;
      return failure(response.status, code, fields ?? {});
    }
    if (schema === null) return { ok: true, data: null as T };
    const parsed = schema.safeParse(json);
    if (!parsed.success) return failure(response.status, "unknown");
    return { ok: true, data: parsed.data };
  }

  return {
    register: (b) => request("POST", "/api/auth/register", UserResponseSchema, b),
    login: (b) => request("POST", "/api/auth/login", UserResponseSchema, b),
    logout: () => request<null>("POST", "/api/auth/logout", null),
    me: () => request("GET", "/api/auth/me", UserResponseSchema),
    getProfile: () => request("GET", "/api/profile", ProfileResponseSchema),
    patchProfile: (b) => request("PATCH", "/api/profile", UpdateProfileResponseSchema, b),
    getSettings: () => request("GET", "/api/settings", SettingsResponseSchema),
    putSettings: (s) => request("PUT", "/api/settings", SettingsResponseSchema, s),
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
