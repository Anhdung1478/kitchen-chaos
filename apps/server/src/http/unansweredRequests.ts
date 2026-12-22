import type { RequestListener, Server } from "node:http";
import type { Socket } from "node:net";
import { LIMITS } from "../config/limits";
import { onNextTurn } from "../time/clock";

/**
 * Closes a connection with more than `LIMITS.httpUnansweredRequests` requests waiting for their
 * answers. An answer counts as waiting until the event loop has gone round once more: Node hands
 * over everything a connection has sent in one go, and no match runs meanwhile.
 *
 * The number of requests over a connection's life is not limited: a proxy sends many players'
 * requests over one, each after the answer to the one before.
 *
 * Call it once every "request" listener is there (Socket.IO's too): it runs before all of them.
 */
export function limitUnansweredRequests(server: Server): void {
  const unanswered = new WeakMap<Socket, number>();

  /** Passes the request on, unless its connection is closed or has too many waiting. */
  const limited =
    (handle: RequestListener): RequestListener =>
    (req, res) => {
      const { socket } = req;
      // The rest of the chunk still arrives after the connection was closed.
      if (socket.destroyed) return;
      const count = (unanswered.get(socket) ?? 0) + 1;
      if (count > LIMITS.httpUnansweredRequests) {
        socket.destroy();
        return;
      }
      unanswered.set(socket, count);
      res.once("close", () => {
        // Not at once: many quick answers can finish before the event loop gets to the matches.
        onNextTurn(() => unanswered.set(socket, (unanswered.get(socket) ?? 1) - 1));
      });
      handle(req, res);
    };

  const listeners = server.listeners("request") as RequestListener[];
  server.removeAllListeners("request");
  server.on(
    "request",
    limited((req, res) => {
      for (const listener of listeners) listener.call(server, req, res);
    }),
  );
  // Node answers an unknown `Expect` header by itself, without a "request" event. Same answer here.
  server.on(
    "checkExpectation",
    limited((_req, res) => res.writeHead(417).end()),
  );
}
