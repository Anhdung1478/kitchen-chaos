import type { MatchClientEvents, MatchServerEvents } from "./protocol/match";
import type { RoomClientEvents, RoomServerEvents } from "./protocol/room";

export * from "./constants";
export * from "./validation";
export * from "./protocol/rest";
export * from "./protocol/room";
export * from "./protocol/match";

/** Every event the client sends (Socket.IO `ClientToServerEvents`). */
export interface ClientToServerEvents extends RoomClientEvents, MatchClientEvents {}

/** Every event the server sends (Socket.IO `ServerToClientEvents`). */
export interface ServerToClientEvents extends RoomServerEvents, MatchServerEvents {}
