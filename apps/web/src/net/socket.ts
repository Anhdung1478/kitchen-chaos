import { io, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import type { ClientToServerEvents, ServerToClientEvents } from "./protocol";

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * The game's Socket.IO client: same origin (the session cookie goes with the handshake),
 * WebSocket only, msgpack. It does not connect until `connect()` is called. The only place in
 * the app that touches `socket.io-client` and the parser.
 */
export function createGameSocket(): GameSocket {
  return io({
    path: "/socket.io",
    transports: ["websocket"],
    parser: msgpackParser,
    autoConnect: false,
    withCredentials: true,
  });
}
