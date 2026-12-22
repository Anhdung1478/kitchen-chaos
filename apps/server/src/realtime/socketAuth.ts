import type { IncomingHttpHeaders } from "node:http";
import { addressKey } from "../auth/addressKey";
import { AuthStoreError } from "../auth/authService";
import { readSessionToken } from "../auth/cookies";
import { isAllowedOrigin } from "../auth/origin";
import type { SlidingWindowLimiter } from "../auth/rateLimiter";
import { isWellFormedToken, type SessionService } from "../auth/sessionService";
import type { AppConfig } from "../config/env";
import type { Logger } from "../util/logger";
import type { KcSocket } from "./types";
import type { UserResets } from "./userResets";

/** `connect_error` messages. The web client keys on `unauthorized` to show the login form. */
export const HANDSHAKE_ERRORS = {
  forbiddenOrigin: "forbidden_origin",
  unauthorized: "unauthorized",
  rateLimited: "rate_limited",
  /** A database failure: never `unauthorized`, so the client shows "server unreachable". */
  internal: "internal_error",
} as const;

/** One header value; a repeated header (an array) is treated as missing, which refuses it. */
function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * The same-origin rule of the HTTP layer applied to handshake headers. Used twice: by Engine.IO's
 * `allowRequest`, so a foreign page never holds a connection, and by the handshake middleware.
 */
export function isAllowedHandshakeOrigin(headers: IncomingHttpHeaders, config: AppConfig): boolean {
  return isAllowedOrigin({
    origin: single(headers.origin),
    host: single(headers.host),
    forwardedHost: single(headers["x-forwarded-host"]),
    trustProxyHops: config.trustProxyHops,
    extraOrigins: config.extraOrigins,
  });
}

/**
 * The rate-limit key of the handshake's client, chosen as Express chooses `req.ip` with
 * `trust proxy` set to a hop count: the chain is the peer address followed by the
 * `X-Forwarded-For` entries from right to left, and the client is entry `trustProxyHops` (or the
 * last one when the chain is shorter). With no trusted hop the header is ignored.
 */
export function handshakeAddressKey(
  peerAddress: string,
  forwardedFor: string | undefined,
  trustProxyHops: number,
): string {
  const chain = [peerAddress];
  if (trustProxyHops > 0 && forwardedFor !== undefined) {
    const entries = forwardedFor
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "");
    chain.push(...entries.reverse());
  }
  return addressKey(chain[Math.min(trustProxyHops, chain.length - 1)] ?? peerAddress);
}

/**
 * The Socket.IO handshake check (network-protocol.md §2, architecture.md §4), in order:
 * 1. the same-origin rule of the HTTP layer (a missing or foreign `Origin` is refused);
 * 2. the `kc_session` cookie of the handshake's `Cookie` header, which must be shaped like a token;
 * 3. one pending handshake per underlying connection (a second CONNECT is refused);
 * 4. `handshakes`, a per-address limiter, before the database is touched;
 * 5. the session look-up. A valid session leaves its user, session id and token on `socket.data`.
 * Logs carry the outcome and the user id only: never a cookie, token, name or e-mail address.
 */
export function createHandshakeMiddleware(deps: {
  config: AppConfig;
  sessions: SessionService;
  logger: Logger;
  handshakes: SlidingWindowLimiter;
  resets: Pick<UserResets, "mark">;
}): (socket: KcSocket, next: (err?: Error) => void) => void {
  const { config, sessions, logger, handshakes, resets } = deps;
  /** The Engine.IO connections with a handshake waiting for the database. */
  const pending = new WeakSet<object>();

  function refuse(outcome: string): Error {
    logger.info("socket refused", { outcome });
    return new Error(outcome);
  }

  async function authenticate(socket: KcSocket): Promise<Error | undefined> {
    const { headers } = socket.handshake;
    if (!isAllowedHandshakeOrigin(headers, config)) return refuse(HANDSHAKE_ERRORS.forbiddenOrigin);
    const token = readSessionToken(single(headers.cookie));
    if (token === undefined || !isWellFormedToken(token)) {
      return refuse(HANDSHAKE_ERRORS.unauthorized);
    }
    const connection: object = socket.conn;
    if (pending.has(connection)) return refuse(HANDSHAKE_ERRORS.rateLimited);
    const key = handshakeAddressKey(
      socket.handshake.address,
      single(headers["x-forwarded-for"]),
      config.trustProxyHops,
    );
    if (!handshakes.tryConsume(key)) return refuse(HANDSHAKE_ERRORS.rateLimited);
    pending.add(connection);
    const resetMark = resets.mark();
    let resolved;
    try {
      resolved = await sessions.resolve(token);
    } finally {
      pending.delete(connection);
    }
    if (resolved === null) return refuse(HANDSHAKE_ERRORS.unauthorized);
    socket.data.user = resolved.user;
    socket.data.sessionId = resolved.user.sessionId;
    socket.data.token = token;
    socket.data.resetMark = resetMark;
    return undefined;
  }

  return (socket, next) => {
    authenticate(socket).then(
      (refusal) => {
        next(refusal);
      },
      (error: unknown) => {
        // The error's code or class only: a Prisma message can print the query's arguments.
        logger.error("socket handshake failed", {
          outcome: HANDSHAKE_ERRORS.internal,
          error: new AuthStoreError("socket handshake", error).message,
        });
        next(new Error(HANDSHAKE_ERRORS.internal));
      },
    );
  };
}
