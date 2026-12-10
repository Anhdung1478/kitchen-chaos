import type { RequestHandler, Response } from "express";
import type { AppConfig } from "../config/env";
import { ApiError } from "../http/errors";
import { AuthStoreError } from "./authService";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "./cookies";
import type { SessionService, SessionUser } from "./sessionService";

/** What `requireAuth` leaves in `res.locals` for the route after it. */
class AuthLocals {
  constructor(
    readonly user: SessionUser,
    readonly token: string,
  ) {}
}

const LOCALS_KEY = "kcAuth";

function authLocals(res: Response): AuthLocals {
  const value: unknown = res.locals[LOCALS_KEY];
  if (!(value instanceof AuthLocals)) {
    throw new Error("requireAuth did not run before this handler");
  }
  return value;
}

/**
 * Lets the request through only with a valid session cookie: otherwise 401 `unauthorized`, clearing
 * the cookie if one was sent. A database error is a 500, never a 401. When the session was
 * refreshed, the cookie is sent again so the browser's expiry slides with the server's.
 */
export function createRequireAuth(deps: {
  sessions: SessionService;
  config: AppConfig;
}): RequestHandler {
  return async (req, res, next) => {
    const token = readSessionToken(req.headers.cookie);
    let resolved;
    try {
      resolved = await deps.sessions.resolve(token);
    } catch (error) {
      // Re-thrown without the Prisma message, which can print the query's arguments.
      throw new AuthStoreError("session look-up", error);
    }
    if (resolved === null || token === undefined) {
      if (token !== undefined) clearSessionCookie(res, deps.config);
      throw new ApiError(401, "unauthorized");
    }
    res.locals[LOCALS_KEY] = new AuthLocals(resolved.user, token);
    if (resolved.refreshed) setSessionCookie(res, token, deps.config);
    next();
  };
}

/** The session user `requireAuth` stored; throws if it did not run. */
export function getSessionUser(res: Response): SessionUser {
  return authLocals(res).user;
}

/** The session token `requireAuth` stored; throws if it did not run. */
export function getSessionToken(res: Response): string {
  return authLocals(res).token;
}
