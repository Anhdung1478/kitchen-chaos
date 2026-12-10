import { io, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import type { UserDto } from "../../../packages/shared/src";
import type { TestServer } from "./testServer";
import { seedUser } from "./users";

export type ClientSocket = Socket;

export interface ConnectOptions {
  /** The whole `Cookie` header, e.g. `kc_session=...`. */
  cookie?: string;
  /** The `Origin` header: default `server.origin`; `null` sends none. */
  origin?: string | null;
  /** More handshake headers (`X-Forwarded-Host`, say). */
  headers?: Record<string, string>;
  /** Default WebSocket only, as the game client. */
  transports?: Array<"websocket" | "polling">;
  /** Default "/", the only namespace the server has. */
  namespace?: string;
}

const DEFAULT_TIMEOUT_MS = 2000;

interface Recorded {
  /** Server events received and not yet taken by `nextEvent`, in arrival order. */
  events: Array<{ event: string; args: unknown[] }>;
  /** Waiters for an event that had not arrived yet. */
  waiters: Array<{ event: string; resolve: (payload: unknown) => void }>;
  /** The reason of the disconnect, once it happened. */
  disconnectReason: string | undefined;
  disconnectWaiters: Array<(reason: string) => void>;
}

const records = new WeakMap<ClientSocket, Recorded>();

function recordOf(socket: ClientSocket): Recorded {
  const record = records.get(socket);
  if (record === undefined) throw new Error("not a socket made by the socket helpers");
  return record;
}

/**
 * A client socket that records every server event from the start, so an event sent right after the
 * handshake (`room:none`, say) is never missed by a listener attached later. Not yet connected.
 */
export function openSocket(server: TestServer, opts: ConnectOptions = {}): ClientSocket {
  const origin = opts.origin === undefined ? server.origin : opts.origin;
  const extraHeaders: Record<string, string> = { ...opts.headers };
  if (origin !== null) extraHeaders.Origin = origin;
  if (opts.cookie !== undefined) extraHeaders.Cookie = opts.cookie;
  const socket = io(`${server.url}${opts.namespace ?? ""}`, {
    transports: opts.transports ?? ["websocket"],
    parser: msgpackParser,
    reconnection: false,
    forceNew: true,
    autoConnect: false,
    extraHeaders,
  });
  const record: Recorded = {
    events: [],
    waiters: [],
    disconnectReason: undefined,
    disconnectWaiters: [],
  };
  records.set(socket, record);
  socket.onAny((event: string, ...args: unknown[]) => {
    const index = record.waiters.findIndex((waiter) => waiter.event === event);
    const waiter = record.waiters[index];
    if (waiter !== undefined) {
      record.waiters.splice(index, 1);
      waiter.resolve(args[0]);
    } else {
      record.events.push({ event, args });
    }
  });
  socket.on("disconnect", (reason) => {
    record.disconnectReason = reason;
    for (const resolve of record.disconnectWaiters.splice(0)) resolve(reason);
  });
  return socket;
}

/** Connects; rejects with the `connect_error` message. */
export function connectSocket(
  server: TestServer,
  opts: ConnectOptions = {},
): Promise<ClientSocket> {
  const socket = openSocket(server, opts);
  return new Promise((resolve, reject) => {
    socket.once("connect", () => {
      socket.off("connect_error");
      resolve(socket);
    });
    socket.once("connect_error", (error) => {
      socket.close();
      reject(new Error(error.message));
    });
    socket.connect();
  });
}

/** Resolves to the `connect_error` message; fails if the socket connects. */
export async function connectError(server: TestServer, opts: ConnectOptions = {}): Promise<string> {
  try {
    const socket = await connectSocket(server, opts);
    socket.close();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("the socket connected");
}

/** Seeds a user with a session (no HTTP) and connects a socket with its cookie. */
export async function connectAsUser(
  server: TestServer,
  opts: Omit<ConnectOptions, "cookie"> & { username?: string } = {},
): Promise<{ socket: ClientSocket; user: UserDto; cookie: string; token: string }> {
  const seeded = await seedUser(server, { username: opts.username });
  const socket = await connectSocket(server, { ...opts, cookie: seeded.cookie });
  return { socket, user: seeded.user, cookie: seeded.cookie, token: seeded.token };
}

/** The first payload of the next `event` not yet taken (including one that already arrived). */
export function nextEvent<T>(
  socket: ClientSocket,
  event: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const record = recordOf(socket);
  const index = record.events.findIndex((entry) => entry.event === event);
  const arrived = record.events[index];
  if (arrived !== undefined) {
    record.events.splice(index, 1);
    return Promise.resolve(arrived.args[0] as T);
  }
  return new Promise((resolve, reject) => {
    const waiter = {
      event,
      resolve: (payload: unknown) => {
        clearTimeout(timer);
        resolve(payload as T);
      },
    };
    const timer = setTimeout(() => {
      record.waiters.splice(record.waiters.indexOf(waiter), 1);
      reject(new Error(`no "${event}" within ${timeoutMs} ms`));
    }, timeoutMs);
    record.waiters.push(waiter);
  });
}

/** The names of the server events received and not taken yet. */
export function pendingEvents(socket: ClientSocket): string[] {
  return recordOf(socket).events.map((entry) => entry.event);
}

/** Resolves to the disconnect reason (at once if the socket is already disconnected). */
export function waitForDisconnect(
  socket: ClientSocket,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<string> {
  const record = recordOf(socket);
  if (record.disconnectReason !== undefined) return Promise.resolve(record.disconnectReason);
  return new Promise((resolve, reject) => {
    const done = (reason: string): void => {
      clearTimeout(timer);
      resolve(reason);
    };
    const timer = setTimeout(() => {
      record.disconnectWaiters.splice(record.disconnectWaiters.indexOf(done), 1);
      reject(new Error(`no disconnect within ${timeoutMs} ms`));
    }, timeoutMs);
    record.disconnectWaiters.push(done);
  });
}

/** Socket.IO packet types (socket.io-parser), for raw packets the client API refuses to send. */
export const PACKET_TYPE = { CONNECT: 0, EVENT: 2 } as const;

/**
 * Sends a raw packet on the socket's namespace through the client's low-level packet method, which
 * skips the client's own checks: an event named `disconnect`, say, or a second CONNECT.
 */
export function sendRawPacket(
  socket: ClientSocket,
  packet: { type: number; data?: unknown },
): void {
  (socket as unknown as { packet(packet: { type: number; data?: unknown }): void }).packet(packet);
}

/** Emits with an ack callback and resolves to the ack. */
export function emitAck<T>(socket: ClientSocket, event: string, payload: unknown): Promise<T> {
  return socket.timeout(DEFAULT_TIMEOUT_MS).emitWithAck(event, payload) as Promise<T>;
}

/** Real time for the server to act on what was already sent (for "nothing happens" checks). */
export function settle(ms = 100): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Closes every given socket (safe on closed ones). */
export function closeSockets(sockets: Iterable<ClientSocket>): void {
  for (const socket of sockets) socket.close();
}
