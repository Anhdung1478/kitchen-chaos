import {
  matchClientPayloadSchemas,
  roomClientPayloadSchemas,
  type ServerToClientEvents,
} from "@kc/shared";
import { AUTH_LIMITER_MAX_KEYS, AuthStoreError } from "../auth/authService";
import { SlidingWindowLimiter } from "../auth/rateLimiter";
import { LIMITS } from "../config/limits";
import type { ServerDeps } from "../deps";
import { MatchCoordinator, type MatchOutbound } from "../match/MatchCoordinator";
import { ResultSaver } from "../persistence/resultSaver";
import type { Services } from "../services";
import type { TimerHandle } from "../time/clock";
import { ConnectionRegistry } from "./connections";
import { guardAgainstFloods } from "./floodGuard";
import { roomChannel } from "./handle";
import { registerMatchHandlers } from "./matchHandlers";
import { RevokedSessions } from "./revokedSessions";
import { onSocketConnected, onSocketDisconnected } from "./presence";
import { ProgressReads } from "./progressReads";
import { createRoomBroadcaster, registerRoomHandlers } from "./roomHandlers";
import { createHandshakeMiddleware, HANDSHAKE_ERRORS } from "./socketAuth";
import { SocketGuard } from "./socketGuard";
import type { KcServer, KcSocket } from "./types";
import { UserResets } from "./userResets";

/** What happens around a connection beyond authentication and the one-socket rule. */
export interface ConnectionHooks {
  /** Runs once a socket is authenticated and registered; `replaced` when it took over a live socket. */
  connected(socket: KcSocket, info: { replaced: boolean }): void;
  /** Runs when a user's current socket disconnects; never for a replaced (stale) socket. */
  disconnected(socket: KcSocket): void;
}

export interface Realtime {
  io: KcServer;
  connections: ConnectionRegistry;
  guard: SocketGuard;
  /** The match runtime: the rooms' launcher, and every running match. */
  matches: MatchCoordinator;
  /** Saves each finished match and announces it (`match:saved`). */
  saver: ResultSaver;
  /**
   * Tells every live socket of the session `session:expired` and disconnects it (after logout).
   * Synchronous; never throws.
   */
  disconnectSession(sessionId: string): void;
  /**
   * After a password reset deleted every session of the user: ends the user's live socket whatever
   * its session, and refuses a handshake in progress that read any session of the user before.
   * Synchronous; never throws.
   */
  disconnectUser(userId: string): void;
  /**
   * After `PATCH /api/profile`: the user's live socket takes the new chef and display name, which
   * the next room it creates or joins uses. A room the user is already in is not changed. Accepted limit: a socket whose handshake
   * resolved the session before the PATCH committed, but which registered after this ran, keeps the
   * old chef and name until it reconnects.
   */
  profileUpdated(userId: string, profile: { chefId: string; displayName: string }): void;
  /**
   * Waits until every finished match is saved (retries keep their schedule), at most `timeoutMs`
   * on the injected clock. Call before close() on shutdown.
   */
  drainSaves(timeoutMs: number): Promise<void>;
  /** Stops every match, the result saver and re-check and disconnects every socket left. Idempotent. */
  close(): void;
}

const CLIENT_EVENTS: ReadonlySet<string> = new Set([
  ...Object.keys(roomClientPayloadSchemas),
  ...Object.keys(matchClientPayloadSchemas),
]);

type SessionEndEvent = Extract<keyof ServerToClientEvents, "session:replaced" | "session:expired">;

const MINUTE_MS = 60_000;

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

/**
 * The Socket.IO layer (network-protocol.md §2): handshake authentication, one live socket per user,
 * a session re-check every `LIMITS.socketSessionRecheckMs`, per-socket limits, and the end of a
 * connection that floods the server (`guardAgainstFloods`). It registers the
 * `room:*` requests (`registerRoomHandlers`) and `match:input` (`registerMatchHandlers`), and builds
 * the `MatchCoordinator` that starts the rooms' matches and sends their events. Every incoming
 * event first passes the per-socket middleware installed here, which drops any name that is not a
 * client event (see `dropUnknownEvents`).
 */
export function createRealtime(
  io: KcServer,
  deps: ServerDeps,
  services: Services,
  hooks?: ConnectionHooks,
): Realtime {
  const { clock, logger } = deps;
  const stopFloodGuard = guardAgainstFloods(io, { clock, logger });
  const connections = new ConnectionRegistry();
  const guard = new SocketGuard(clock);
  const revoked = new RevokedSessions(
    clock,
    LIMITS.socketRevokedSessionMemoryMs,
    LIMITS.socketRevokedSessionMemoryMax,
  );
  const resets = new UserResets(
    clock,
    LIMITS.socketRevokedSessionMemoryMs,
    LIMITS.socketRevokedSessionMemoryMax,
  );
  const handshakes = new SlidingWindowLimiter({
    limit: LIMITS.socketHandshakesPerAddressPerMinute,
    windowMs: MINUTE_MS,
    clock,
    maxKeys: AUTH_LIMITER_MAX_KEYS,
    logger,
  });
  // Pruned with the other limiters by the job `startServer` runs.
  services.limiters.push(handshakes);
  /** The re-check interval of every live socket; a socket is here exactly while it is live. */
  const rechecks = new Map<KcSocket, TimerHandle>();
  let closed = false;
  const out: MatchOutbound = {
    toUser(userId, event, payload) {
      const socket = connections.current(userId);
      if (socket === undefined) return;
      (socket.emit as (name: string, data: unknown) => boolean)(event, payload);
    },
    toRoom(code, event, payload) {
      (io.to(roomChannel(code)).emit as (name: string, data: unknown) => boolean)(event, payload);
    },
  };
  const matches = new MatchCoordinator({
    engine: deps.engine,
    clock,
    random: deps.random,
    rooms: services.rooms,
    out,
    logger,
  });
  // `match:saved` goes to each participant's current socket: the room may be gone by then.
  const saver = new ResultSaver({
    service: services.results,
    clock,
    logger,
    notify(info, outcome) {
      const { matchId, levelId, stars } = info.result;
      // Saved, so the rooms' players have won it: the host's stages open before the announcement.
      for (const player of info.result.players) {
        services.rooms.recordStars(player.userId, levelId, stars);
      }
      const { personalBests, openedStages } = outcome;
      // Each player is told only what opened for them.
      for (const { userId } of info.result.players) {
        const opened = openedStages[userId] ?? [];
        out.toUser(userId, "match:saved", { matchId, personalBests, openedStages: opened });
      }
    },
  });
  matches.onMatchEnded((info) => saver.enqueue(info));
  const progressReads = new ProgressReads({
    service: services.progress,
    rooms: services.rooms,
    clock,
    logger,
  });
  services.rooms.addListener(createRoomBroadcaster(io, connections));
  services.rooms.addListener(progressReads);
  services.rooms.addListener(matches);
  /** By default the presence rules: the server-driven rejoin and the slot hold (presence.ts). */
  const connectionHooks: ConnectionHooks = hooks ?? {
    connected(socket, { replaced }) {
      onSocketConnected(socket, { rooms: services.rooms, matches, saver, replaced });
    },
    disconnected(socket) {
      onSocketDisconnected(socket, { rooms: services.rooms, matches, connections });
    },
  };

  /** Sends the event, then disconnects the socket even if the send failed; never throws. */
  function endSocket(socket: KcSocket, event: SessionEndEvent): void {
    try {
      socket.emit(event, {});
    } catch (error) {
      logger.error("sending a session event failed", { event, errorClass: errorClass(error) });
    }
    try {
      socket.disconnect(true);
    } catch (error) {
      logger.error("disconnecting a socket failed", { event, errorClass: errorClass(error) });
    }
  }

  function runHook(name: keyof ConnectionHooks, run: () => void): void {
    try {
      run();
    } catch (error) {
      logger.error("socket hook failed", { hook: name, errorClass: errorClass(error) });
    }
  }

  /**
   * Re-checks the socket's session on the injected clock. Logout disconnects its session's sockets at
   * once (`disconnectSession`), but login and registration do not actively disconnect the sockets of
   * a session they revoke (ruling): such a socket ends here, at most `socketSessionRecheckMs` later.
   * `resolve` may slide the session's expiry, as an HTTP request does (ruling: an open game tab is
   * use of the session). A database failure skips one check and never disconnects; a result that
   * arrives after the socket has gone does nothing. A check is skipped while the previous one is
   * still running.
   */
  function startRecheck(socket: KcSocket): void {
    const { userId } = socket.data.user;
    let running = false;
    const handle = clock.setInterval(() => {
      if (running) return;
      running = true;
      void Promise.resolve()
        .then(() => services.sessions.resolve(socket.data.token))
        .then(
          (resolved) => {
            if (!rechecks.has(socket) || resolved !== null) return;
            logger.info("socket session ended", { userId, outcome: "expired" });
            endSocket(socket, "session:expired");
          },
          (error: unknown) => {
            logger.error("socket session re-check failed", {
              userId,
              error: new AuthStoreError("session re-check", error).message,
            });
          },
        )
        .catch((error: unknown) => {
          logger.error("socket session re-check failed", { userId, errorClass: errorClass(error) });
        })
        .finally(() => {
          running = false;
        });
    }, LIMITS.socketSessionRecheckMs);
    rechecks.set(socket, handle);
  }

  function stopRecheck(socket: KcSocket): void {
    const handle = rechecks.get(socket);
    if (handle === undefined) return;
    clock.clearInterval(handle);
    rechecks.delete(socket);
  }

  function onDisconnect(socket: KcSocket): void {
    stopRecheck(socket);
    guard.forget(socket.id);
    const current = connections.unregister(socket);
    logger.info("socket disconnected", { userId: socket.data.user.userId, stale: !current });
    if (current) runHook("disconnected", () => connectionHooks.disconnected(socket));
  }

  /**
   * Per-socket event middleware, the first one, so it runs before every listener. The msgpack parser
   * does not refuse reserved event names (the default parser does), so a client could otherwise
   * emit `disconnect`, `disconnecting`, `error` or `newListener` on the server socket's own emitter.
   * Any name that is not a string in the client-event set is dropped (`next` is never called) and
   * counts as an invalid payload; past the limit the socket is disconnected. `onAny` listeners run
   * before this middleware in Socket.IO and still see such events: do not use `onAny`.
   */
  function dropUnknownEvents(
    socket: KcSocket,
  ): (event: unknown[], next: (err?: Error) => void) => void {
    return (event, next) => {
      const name = event[0];
      if (typeof name === "string" && CLIENT_EVENTS.has(name)) {
        next();
        return;
      }
      if (guard.recordInvalid(socket.id)) {
        logger.info("socket disconnected for invalid payloads", {
          userId: socket.data.user.userId,
        });
        socket.disconnect(true);
      }
    };
  }

  // Connections that finish their handshake after `close()` are refused.
  io.use((_socket, next) => {
    next(closed ? new Error(HANDSHAKE_ERRORS.internal) : undefined);
  });
  io.use(
    createHandshakeMiddleware({
      config: deps.config,
      sessions: services.sessions,
      logger,
      handshakes,
      resets,
    }),
  );

  io.on("connection", (socket) => {
    if (closed) {
      socket.disconnect(true);
      return;
    }
    const { userId, sessionId } = socket.data.user;
    if (revoked.has(sessionId)) {
      // Its look-up finished just before a logout of this session: it must not live on.
      logger.info("socket session ended", { userId, outcome: "logout" });
      endSocket(socket, "session:expired");
      return;
    }
    if (resets.hasSince(userId, socket.data.resetMark)) {
      // It read a session before the password reset, perhaps one a login had replaced meanwhile.
      logger.info("socket session ended", { userId, outcome: "password_reset" });
      endSocket(socket, "session:expired");
      return;
    }
    const replaced = connections.register(socket);
    socket.on("disconnect", () => {
      // A real close sets `connected` to false before emitting "disconnect" (Socket.IO 4.8
      // `Socket._onclose`); anything else is not a disconnect.
      if (socket.connected) return;
      onDisconnect(socket);
    });
    socket.use(dropUnknownEvents(socket));
    registerRoomHandlers(socket, {
      rooms: services.rooms,
      profiles: services.profiles,
      progress: progressReads,
      guard,
      logger,
      launcher: matches,
    });
    registerMatchHandlers(socket, { coordinator: matches, guard, connections, logger });
    startRecheck(socket);
    // The older socket's own disconnect runs inside this call and is stale: it is unregistered
    // already, so `unregister` returns false for it.
    if (replaced !== undefined) endSocket(replaced, "session:replaced");
    logger.info("socket connected", { userId, replaced: replaced !== undefined });
    if (socket.connected) {
      runHook("connected", () =>
        connectionHooks.connected(socket, { replaced: replaced !== undefined }),
      );
    }
  });

  return {
    io,
    connections,
    guard,
    matches,
    saver,
    drainSaves: (timeoutMs) => saver.drain(timeoutMs),
    profileUpdated(userId, profile) {
      const socket = connections.current(userId);
      if (socket === undefined) return;
      socket.data.user.chefId = profile.chefId;
      socket.data.user.displayName = profile.displayName;
    },
    disconnectSession(sessionId) {
      try {
        revoked.add(sessionId);
        const socket = connections.bySession(sessionId);
        if (socket === undefined) return;
        logger.info("socket session ended", { userId: socket.data.user.userId, outcome: "logout" });
        endSocket(socket, "session:expired");
      } catch (error) {
        logger.error("disconnecting a session failed", { errorClass: errorClass(error) });
      }
    },
    disconnectUser(userId) {
      try {
        resets.add(userId);
        // By user, not by session: a login may have replaced the socket's session a moment ago, and
        // such a socket otherwise lives until its next re-check.
        const socket = connections.current(userId);
        if (socket === undefined) return;
        logger.info("socket session ended", { userId, outcome: "password_reset" });
        endSocket(socket, "session:expired");
      } catch (error) {
        logger.error("disconnecting a user failed", { errorClass: errorClass(error) });
      }
    },
    close() {
      if (closed) return;
      closed = true;
      // First, so no match sends anything to the sockets closed below.
      try {
        matches.stopAll();
      } catch (error) {
        logger.error("stopping the matches failed", { errorClass: errorClass(error) });
      }
      saver.stop();
      progressReads.stop();
      for (const socket of [...rechecks.keys()]) stopRecheck(socket);
      for (const socket of connections.all()) {
        try {
          socket.disconnect(true);
        } catch (error) {
          logger.error("closing a socket failed", { errorClass: errorClass(error) });
        }
      }
      stopFloodGuard();
      // After the sockets are gone: stops every room timer and silences the room listeners.
      services.rooms.closeAll();
    },
  };
}
