import type { ClientToServerEvents, ServerToClientEvents } from "@kc/shared";
import type { Server, Socket } from "socket.io";
import type { SessionUser } from "../auth/sessionService";

/** Event names come from `@kc/shared`; incoming payloads are untrusted, so they are typed unknown. */
export type RawClientEvents = {
  [K in keyof ClientToServerEvents]: (payload: unknown, ack?: unknown) => void;
};

/**
 * What the handshake leaves on every connected socket. `token` stays in server memory only, for the
 * periodic session re-check: it is never emitted, logged or put in an error.
 */
export interface SocketData {
  user: SessionUser;
  /** The session the socket was authenticated with (equal to `user.sessionId`). */
  sessionId: string;
  token: string;
  /** `UserResets.mark()` from just before the session was read. */
  resetMark: number;
}

export type KcServer = Server<
  RawClientEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
export type KcSocket = Socket<
  RawClientEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
