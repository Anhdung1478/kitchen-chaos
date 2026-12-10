import { create } from "zustand";

/** Whether the game server answered its health check. */
export type ServerStatus = "checking" | "online" | "offline";

export interface AppState {
  serverStatus: ServerStatus;
  setServerStatus: (status: ServerStatus) => void;
}

/** App-wide UI state. Fast per-frame data (positions) never goes through this store. */
export const useAppStore = create<AppState>()((set) => ({
  serverStatus: "checking",
  setServerStatus: (status) => set({ serverStatus: status }),
}));
