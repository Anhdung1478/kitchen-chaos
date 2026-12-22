import { io, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import type { ClientToServerEvents, ServerToClientEvents } from "./protocol";

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * The game's Socket.IO client: same origin (the session cookie goes with the handshake),
 * WebSocket only, msgpack. It does not connect until `connect()` is called. The only place in
 * the app that touches `socket.io-client` and the parser.
 *
 * Nothing emitted before a disconnect is sent after it. Socket.IO keeps an emit that finds the
 * connection already dead (the ping has expired, but the socket has not closed yet) and sends it
 * first thing on the next connection. An input's number is then wrong for the new match runtime,
 * and a lobby request was already answered `offline`. So what it kept is dropped on every
 * disconnect. While disconnected the app emits nothing.
 */
export function createGameSocket(): GameSocket {
  const socket: GameSocket = io({
    path: "/socket.io",
    transports: ["websocket"],
    parser: msgpackParser,
    autoConnect: false,
    withCredentials: true,
  });
  socket.on("disconnect", () => {
    socket.sendBuffer = [];
  });
  return socket;
}
