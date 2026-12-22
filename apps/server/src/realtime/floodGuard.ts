import { LIMITS } from "../config/limits";
import type { Clock, TimerHandle } from "../time/clock";
import type { Logger } from "../util/logger";
import type { KcServer, KcSocket } from "./types";

type Connection = KcSocket["conn"];

/** What is used of the `ws` socket Engine.IO keeps on the request, which `conn` does not declare. */
interface WebSocket {
  /** Text and control frames arrive as a Buffer too. */
  on(event: "message" | "ping" | "pong", listener: (data: Buffer) => void): void;
  once(event: "close", listener: () => void): void;
  pause(): void;
  terminate(): void;
}

/** The `ws` server Engine.IO keeps for its upgrades; its types declare neither. */
interface UpgradeServer {
  ws: { options: { maxFragments: number } };
}

/**
 * How many messages one connection may send: `LIMITS.socketFlood.burst` at once, refilled at
 * `perSecond`. A message costs one, and one more for every full `extraCostBytes` of its size.
 */
export class MessageBudget {
  private left: number = LIMITS.socketFlood.burst;
  private countedAt: number;

  constructor(private readonly clock: Clock) {
    this.countedAt = clock.now();
  }

  /** Counts one message; false when the connection has sent too much. */
  spend(bytes: number): boolean {
    const { burst, perSecond, extraCostBytes } = LIMITS.socketFlood;
    const now = this.clock.now();
    const refill = (Math.max(0, now - this.countedAt) * perSecond) / 1000;
    this.countedAt = now;
    const cost = 1 + Math.floor(bytes / extraCostBytes);
    this.left = Math.min(burst, this.left + refill) - cost;
    return this.left >= 0;
  }
}

/**
 * Closes a connection that sends far more than any game client does (`LIMITS.socketFlood`), before
 * and after its login. It counts every WebSocket message and control frame, also those that the
 * per-socket limits drop. The player's socket is told of the disconnect first, so the web client
 * tries once more and then stops (`ConnectionManager` in the web app) instead of reconnecting for
 * ever; meanwhile nothing more is read, and `LIMITS.socketFloodCloseMs` later the connection is cut.
 *
 * It counts whole messages, so `ws` itself closes a connection whose message comes in more than
 * `LIMITS.socketMaxFragments` frames.
 *
 * Returns the function that ends the waits at shutdown.
 */
export function guardAgainstFloods(
  io: KcServer,
  { clock, logger }: { clock: Clock; logger: Logger },
): () => void {
  const closing = new Map<WebSocket, TimerHandle>();

  function cut(connection: Connection, webSocket: WebSocket): void {
    const sockets = [...io.sockets.sockets.values()].filter((s) => s.conn === connection);
    const userId = sockets[0]?.data.user.userId;
    logger.info("connection closed for sending too much", { userId });
    closing.set(
      webSocket,
      clock.setTimeout(() => webSocket.terminate(), LIMITS.socketFloodCloseMs),
    );
    for (const socket of sockets) socket.disconnect(true);
    connection.close();
    webSocket.pause();
  }

  // The game client opens one WebSocket for each connection. A request that names an existing
  // connection would move it to a second one, past the count kept for the first.
  io.engine.use(
    (req: { _query: Record<string, string> }, _res: unknown, next: (error?: Error) => void) => {
      // `ws` reads this option at each upgrade, which follows this. Not set once: Engine.IO makes a
      // new `ws` server when the HTTP server starts to listen, and passes no such option on.
      (io.engine as unknown as UpgradeServer).ws.options.maxFragments = LIMITS.socketMaxFragments;
      next(req._query.sid === undefined ? undefined : new Error("one transport per connection"));
    },
  );

  io.engine.on("connection", (connection: Connection) => {
    const webSocket = (connection.request as { websocket?: WebSocket }).websocket;
    if (webSocket === undefined) {
      connection.close();
      return;
    }
    const budget = new MessageBudget(clock);
    const count = (data: Buffer): void => {
      if (closing.has(webSocket) || budget.spend(data.length)) return;
      cut(connection, webSocket);
    };
    webSocket.on("message", count);
    webSocket.on("ping", count);
    webSocket.on("pong", count);
    webSocket.once("close", () => {
      const timer = closing.get(webSocket);
      if (timer !== undefined) clock.clearTimeout(timer);
      closing.delete(webSocket);
    });
  });

  return () => {
    for (const [webSocket, timer] of closing) {
      clock.clearTimeout(timer);
      webSocket.terminate();
    }
    closing.clear();
  };
}
