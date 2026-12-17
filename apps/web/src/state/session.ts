import { create } from "zustand";
import { api, setUnauthorizedHandler, type ApiResult } from "../net/api";
import type { UserDto, UserResponse } from "../net/protocol";
import { forgetLocalLanguageChoice, keepLocalLanguageOnNextLoad, useSettings } from "./settings";

export type SessionStatus = "checking" | "authenticated" | "anonymous" | "unreachable";
export type SessionNotice = "expired" | "replaced" | "loggedOut";

export type UnreachableReason = "network" | "server";

export interface SessionState {
  status: SessionStatus;
  /** Why the server could not be asked, while `status` is "unreachable". */
  unreachableReason: UnreachableReason | null;
  user: UserDto | null;
  notice: SessionNotice | null;
  bootstrap(): Promise<void>;
  retryBootstrap(): Promise<void>;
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
    set({
      status: "authenticated",
      unreachableReason: null,
      user: result.data.user,
      notice: null,
    });
    await useSettings.getState().load();
  }

  setUnauthorizedHandler(() => get().expire("expired"));

  return {
    status: "checking",
    unreachableReason: null,
    user: null,
    notice: null,

    async bootstrap() {
      const result = await api.me();
      if (result.ok) await accept(result);
      else if (result.status === 401) {
        forgetLocalLanguageChoice();
        set({ status: "anonymous", unreachableReason: null, user: null });
      } else
        set({
          status: "unreachable",
          unreachableReason: result.code === "network" ? "network" : "server",
          user: null,
        });
    },

    async retryBootstrap() {
      set({ status: "checking", unreachableReason: null });
      await get().bootstrap();
    },

    async login(identifier, password) {
      const result = await api.login({ identifier, password });
      // An existing account has its own language: a register choice never reaches it.
      if (result.ok) forgetLocalLanguageChoice();
      await accept(result);
      return result;
    },

    async register(username, email, password) {
      // The account is created without a language (the API takes none), so it starts with the
      // default; the language picked on the logged-out screens is applied and saved afterwards.
      const result = await api.register({ username, email, password });
      // The settings load keeps the language chosen so far (and saves it), now or on a retry.
      if (result.ok) keepLocalLanguageOnNextLoad();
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
