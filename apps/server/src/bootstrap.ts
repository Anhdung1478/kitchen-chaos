import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { Server as SocketIOServer } from "socket.io";
import { createApp } from "./app";
import { startLimiterPruning } from "./auth/rateLimiter";
import { startSessionPurge } from "./auth/sessionService";
import { LIMITS } from "./config/limits";
import type { ServerDeps } from "./deps";
import { limitUnansweredRequests } from "./http/unansweredRequests";
import { packetParser } from "./realtime/packetParser";
import { isAllowedHandshakeOrigin } from "./realtime/socketAuth";
import { createRealtime, type Realtime } from "./realtime/socketServer";
import type { KcServer } from "./realtime/types";
import { createServices, disposeServices, type Services } from "./services";

/**
 * Why: with the defaults (25 s + 20 s) a silently dropped link is noticed only after about 45 s,
 * far too late for a short match. Cost: a client stalled for over ~10 s is treated as disconnected
 * and rejoins through the slot hold.
 */
export const SOCKET_PING_INTERVAL_MS = 5000;
export const SOCKET_PING_TIMEOUT_MS = 5000;

export interface RunningServer {
  app: Express;
  httpServer: HttpServer;
  io: KcServer;
  realtime: Realtime;
  services: Services;
  /** The port actually bound (useful when 0 was requested). */
  port: number;
  close(): Promise<void>;
}

/**
 * Starts Express and Socket.IO on one HTTP server. Socket.IO uses the msgpack parser and the
 * WebSocket transport only (network-protocol.md §2). `close()` leaves the Prisma client to its owner.
 */
export async function startServer(
  deps: ServerDeps,
  opts: { port?: number } = {},
): Promise<RunningServer> {
  if (deps.config.nodeEnv === "production" && deps.config.unlockAllStages) {
    deps.logger.warn("UNLOCK_ALL_STAGES is on: every stage is open to every player");
  }
  const services = createServices(deps);
  // The app is built before the realtime layer: logout reaches the sockets through this holder,
  // and a call made before it is filled does nothing.
  const holder: { realtime?: Realtime } = {};
  const app = createApp(deps, services, {
    disconnectSession: (sessionId) => holder.realtime?.disconnectSession(sessionId),
    disconnectUser: (userId) => holder.realtime?.disconnectUser(userId),
    profileUpdated: (userId, profile) => holder.realtime?.profileUpdated(userId, profile),
  });
  const httpServer = createServer(app);
  // No `cors` option: no cross-origin allowance; the handshake applies the same-origin rule.
  const io: KcServer = new SocketIOServer(httpServer, {
    // It does not refuse reserved event names (`disconnect`, `error`, ...) as Socket.IO's default
    // parser does: the per-socket middleware in `createRealtime` (`dropUnknownEvents`) is the
    // defence, dropping every event that is not a client event before any listener runs.
    parser: packetParser,
    transports: ["websocket"],
    maxHttpBufferSize: LIMITS.socketMaxPayloadBytes,
    serveClient: false,
    pingInterval: SOCKET_PING_INTERVAL_MS,
    pingTimeout: SOCKET_PING_TIMEOUT_MS,
    // A foreign or missing Origin never holds a connection; the handshake middleware checks again.
    allowRequest: (req, callback) => {
      callback(null, isAllowedHandshakeOrigin(req.headers, deps.config));
    },
  });
  limitUnansweredRequests(httpServer);
  const realtime = createRealtime(io, deps, services);
  holder.realtime = realtime;
  services.disposers.push(() => realtime.close());

  try {
    await new Promise<void>((resolve, reject) => {
      httpServer.once("error", reject);
      httpServer.listen(opts.port ?? deps.config.port, () => {
        httpServer.off("error", reject);
        resolve();
      });
    });
  } catch (error) {
    // Stop whatever the services started; the listen error is the one to report.
    try {
      disposeServices(services);
    } catch {
      // ignored on purpose
    }
    throw error;
  }
  services.disposers.push(
    startLimiterPruning(deps.clock, services.limiters, LIMITS.limiterPruneIntervalMs),
  );
  // The same job deletes the expired sessions and the expired password-reset codes.
  const expiredRows = {
    purgeExpired: () =>
      Promise.all([services.sessions.purgeExpired(), services.passwordReset.purgeExpired()]),
  };
  services.disposers.push(
    startSessionPurge(deps.clock, expiredRows, deps.logger, LIMITS.sessionPurgeIntervalMs),
  );

  return {
    app,
    httpServer,
    io,
    realtime,
    services,
    port: (httpServer.address() as AddressInfo).port,
    close: async () => {
      // io.close() disconnects every socket and closes the HTTP server.
      const closed = io.close();
      httpServer.closeAllConnections();
      try {
        disposeServices(services);
      } finally {
        await closed;
      }
    },
  };
}
