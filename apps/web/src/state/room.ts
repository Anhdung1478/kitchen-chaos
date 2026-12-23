import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { RoomPlayer, RoomState } from "../net/protocol";

/**
 * `reconnecting`: the connection dropped and is being retried. `offline`: lost for good; the
 * player must act (reload the page).
 */
export type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting" | "offline";

/**
 * Why the player is no longer in their room: it closed, it closed for being idle, or their place in
 * it was gone when they came back from a lost connection (the room itself may still be open).
 */
export type ClosedNotice = "closed" | "idle" | "lost";

/** The catalogue key of what the player is told. */
export const CLOSED_NOTICE_KEYS = {
  closed: "menu.roomClosed",
  idle: "menu.roomClosedIdle",
  lost: "menu.roomLost",
} as const satisfies Record<ClosedNotice, string>;

export interface RoomStoreState {
  /** The room the server says we are in; null when we hold no slot. */
  room: RoomState | null;
  status: ConnectionStatus;
  /** Why the room went away, for the main menu; cleared by whoever shows it. */
  closedNotice: ClosedNotice | null;
  /**
   * False from the moment a connection opens (and on every reconnect) until that connection's
   * first `room:state` or `room:none`: until then `room` may be stale or not yet sent. True
   * otherwise, including when there is no socket.
   */
  roomKnown: boolean;
  setRoom(r: RoomState | null): void;
  setStatus(s: ConnectionStatus): void;
  setClosedNotice(n: ClosedNotice | null): void;
  setRoomKnown(known: boolean): void;
}

/** The room and the socket's state. Written by the connection manager and the room client. */
export const useRoom: UseBoundStore<StoreApi<RoomStoreState>> = create<RoomStoreState>()((set) => ({
  room: null,
  status: "idle",
  closedNotice: null,
  roomKnown: true,
  setRoom: (room) => set({ room }),
  setStatus: (status) => set({ status }),
  setClosedNotice: (closedNotice) => set({ closedNotice }),
  setRoomKnown: (roomKnown) => set({ roomKnown }),
}));

/** This player's entry in the room (`userId` is the session user's `id`). */
export function selectMyPlayer(
  s: Pick<RoomStoreState, "room">,
  userId: string | undefined,
): RoomPlayer | null {
  if (userId === undefined || s.room === null) return null;
  return s.room.players.find((p) => p.userId === userId) ?? null;
}

export function selectIsHost(s: Pick<RoomStoreState, "room">, userId: string | undefined): boolean {
  return userId !== undefined && s.room !== null && s.room.hostUserId === userId;
}

/**
 * The catalogue key of the connection message a screen should show: `error.offline` while
 * reconnecting, `error.connectionLost` once the connection is lost for good, else null.
 */
export function selectConnectionMessage(
  s: RoomStoreState,
): "error.offline" | "error.connectionLost" | null {
  if (s.status === "reconnecting") return "error.offline";
  if (s.status === "offline") return "error.connectionLost";
  return null;
}
