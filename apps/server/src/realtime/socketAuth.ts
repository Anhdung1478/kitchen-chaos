import { AuthStoreError } from "../auth/authService";
import { readSessionToken } from "../auth/cookies";
import { isAllowedOrigin } from "../auth/origin";
import { isWellFormedToken, type SessionService } from "../auth/sessionService";
import type { AppConfig } from "../config/env";
import type { Logger } from "../util/logger";
import type { KcSocket } from "./types";

/** `connect_error` messages. The web client keys on `unauthorized` to show the login form. */
export const HANDSHAKE_ERRORS = {
  forbiddenOrigin: "forbidden_origin",
  unauthorized: "unauthorized",
  /** A database failure: never `unauthorized`, so the client shows "server unreachable". */
  internal: "internal_error",
} as const;

/** One header value; a repeated header (an array) is treated as missing, which refuses it. */
function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * The Socket.IO handshake check (network-protocol.md §2, architecture.md §4): the same-origin rule
 * of the HTTP layer first (a missing or foreign `Origin` is refused before any database work), then
 * the `kc_session` cookie of the handshake's `Cookie` header. A value that is not shaped like a token
 * is refused without a query. A valid session leaves its user, session id and token on
 * `socket.data`. Logs carry the outcome and the user id only.
 */
export function createHandshakeMiddleware(deps: {
  config: AppConfig;
  sessions: SessionService;
  logger: Logger;
}): (socket: KcSocket, next: (err?: Error) => void) => void {
  const { config, sessions, logger } = deps;

  async function authenticate(socket: KcSocket): Promise<Error | undefined> {
    const { headers } = socket.handshake;
    const allowed = isAllowedOrigin({
      origin: single(headers.origin),
      host: single(headers.host),
      forwardedHost: single(headers["x-forwarded-host"]),
      trustProxyHops: config.trustProxyHops,
      extraOrigins: config.extraOrigins,
    });
    if (!allowed) {
      logger.info("socket refused", { outcome: HANDSHAKE_ERRORS.forbiddenOrigin });
      return new Error(HANDSHAKE_ERRORS.forbiddenOrigin);
    }
    const token = readSessionToken(single(headers.cookie));
    const resolved =
      token !== undefined && isWellFormedToken(token) ? await sessions.resolve(token) : null;
    if (token === undefined || resolved === null) {
      logger.info("socket refused", { outcome: HANDSHAKE_ERRORS.unauthorized });
      return new Error(HANDSHAKE_ERRORS.unauthorized);
    }
    socket.data.user = resolved.user;
    socket.data.sessionId = resolved.user.sessionId;
    socket.data.token = token;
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
