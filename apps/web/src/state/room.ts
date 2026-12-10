import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { RoomPlayer, RoomState } from "../net/protocol";

export type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting" | "offline";

export interface RoomStoreState {
  /** The room the server says we are in; null when we hold no slot. */
  room: RoomState | null;
  status: ConnectionStatus;
  /** Why the room went away, for the main menu; cleared by whoever shows it. */
  closedNotice: "closed" | "idle" | null;
  setRoom(r: RoomState | null): void;
  setStatus(s: ConnectionStatus): void;
  setClosedNotice(n: "closed" | "idle" | null): void;
}

/** The room and the socket's state. Written by the connection manager and the room client. */
export const useRoom: UseBoundStore<StoreApi<RoomStoreState>> = create<RoomStoreState>()((set) => ({
  room: null,
  status: "idle",
  closedNotice: null,
  setRoom: (room) => set({ room }),
  setStatus: (status) => set({ status }),
  setClosedNotice: (closedNotice) => set({ closedNotice }),
}));

/** This player's entry in the room (`userId` is the session user's `id`). */
export function selectMyPlayer(s: RoomStoreState, userId: string | undefined): RoomPlayer | null {
  if (userId === undefined || s.room === null) return null;
  return s.room.players.find((p) => p.userId === userId) ?? null;
}

export function selectIsHost(s: RoomStoreState, userId: string | undefined): boolean {
  return userId !== undefined && s.room !== null && s.room.hostUserId === userId;
}
