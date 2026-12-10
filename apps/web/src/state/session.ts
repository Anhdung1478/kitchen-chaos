import { create } from "zustand";
import { api, type ApiResult } from "../net/api";
import type { UserDto, UserResponse } from "../net/protocol";
import { useSettings } from "./settings";

export type SessionStatus = "checking" | "authenticated" | "anonymous";
export type SessionNotice = "expired" | "replaced" | "loggedOut";

export interface SessionState {
  status: SessionStatus;
  user: UserDto | null;
  notice: SessionNotice | null;
  bootstrap(): Promise<void>;
  login(identifier: string, password: string): Promise<ApiResult<UserResponse>>;
  register(username: string, email: string, password: string): Promise<ApiResult<UserResponse>>;
  logout(): Promise<void>;
  expire(reason: "expired" | "replaced"): void;
  patchUser(patch: Partial<UserDto>): void;
  clearNotice(): void;
}

/** Who is logged in. The session token lives in an HttpOnly cookie and is never visible here. */
export const useSession = create<SessionState>()((set, get) => {
  async function accept(result: ApiResult<UserResponse>): Promise<void> {
    if (!result.ok) return;
    set({ status: "authenticated", user: result.data.user, notice: null });
    await useSettings.getState().load();
  }

  return {
    status: "checking",
    user: null,
    notice: null,

    async bootstrap() {
      const result = await api.me();
      if (result.ok) await accept(result);
      else set({ status: "anonymous", user: null });
    },

    async login(identifier, password) {
      const result = await api.login({ identifier, password });
      await accept(result);
      return result;
    },

    async register(username, email, password) {
      const result = await api.register({ username, email, password });
      await accept(result);
      return result;
    },

    async logout() {
      await api.logout();
      useSettings.getState().reset();
      set({ status: "anonymous", user: null, notice: "loggedOut" });
    },

    expire(reason) {
      if (get().status !== "authenticated") return;
      useSettings.getState().reset();
      set({ status: "anonymous", user: null, notice: reason });
    },

    patchUser(patch) {
      const { user } = get();
      if (user !== null) set({ user: { ...user, ...patch } });
    },

    clearNotice() {
      set({ notice: null });
    },
  };
});
