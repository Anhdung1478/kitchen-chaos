import {
  LoginRequestSchema,
  RegisterRequestSchema,
  type UserDto,
  type UserResponse,
} from "@kc/shared";
import { Router, type Request, type Response } from "express";
import type { AppConfig } from "../config/env";
import { ApiError, parseOrThrow, type ApiFieldCode } from "../http/errors";
import type { Logger } from "../util/logger";
import { addressKey } from "./addressKey";
import { AuthStoreError, type AuthService, type RegisterResult } from "./authService";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "./cookies";
import { createRequireAuth, getSessionUser } from "./middleware";
import type { SessionService } from "./sessionService";

export interface AuthRouterDeps {
  auth: AuthService;
  sessions: SessionService;
  config: AppConfig;
  logger: Logger;
  /** Disconnects every live socket of a session; called after a logout revoked it. */
  disconnectSession: (sessionId: string) => void;
}

/** Exactly the four `UserDto` keys, whatever else the source object carries. */
function userResponse(user: UserDto): UserResponse {
  return {
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      chefId: user.chefId,
    },
  };
}

/** The rate-limit key of the client address; a request without one is a server error (500). */
function clientKey(req: Request): string {
  const ip = req.ip;
  if (ip === undefined) throw new Error("the request has no client address");
  return addressKey(ip);
}

function tooManyAttempts(retryAfterMs: number): ApiError {
  return new ApiError(429, "too_many_attempts", undefined, undefined, retryAfterMs);
}

function takenFields(
  fields: Extract<RegisterResult, { fields: unknown }>["fields"],
): Record<string, ApiFieldCode> {
  const result: Record<string, ApiFieldCode> = {};
  if (fields.username !== undefined) result.username = fields.username;
  if (fields.email !== undefined) result.email = fields.email;
  return result;
}

/**
 * The `/api/auth` routes (network-protocol.md §1). Bodies are validated before the auth service runs,
 * so a 400 spends no rate-limit slot and runs no hash. Logs carry the outcome and the user id only:
 * never a body, cookie, token, identifier or e-mail address.
 */
export function createAuthRouter(deps: AuthRouterDeps): Router {
  const { auth, sessions, config, logger } = deps;
  const requireAuth = createRequireAuth({ sessions, config });
  const router = Router();

  /** Revokes the session cookie the client presented, if any, then starts a new session. */
  async function startSession(req: Request, res: Response, userId: string): Promise<void> {
    const presented = readSessionToken(req.headers.cookie);
    let token: string;
    try {
      if (presented !== undefined) await sessions.revoke(presented);
      ({ token } = await sessions.create(userId));
    } catch (error) {
      throw new AuthStoreError("session start", error);
    }
    setSessionCookie(res, token, config);
  }

  router.post("/register", async (req, res) => {
    const body = parseOrThrow(RegisterRequestSchema, req.body);
    const result = await auth.register(body, clientKey(req));
    if (!result.ok) {
      logger.info("registration refused", { outcome: result.code });
      if (result.code === "too_many_attempts") throw tooManyAttempts(result.retryAfterMs);
      throw new ApiError(409, result.code, undefined, takenFields(result.fields));
    }
    await startSession(req, res, result.user.id);
    logger.info("registration", { outcome: "ok", userId: result.user.id });
    res.status(201).json(userResponse(result.user));
  });

  router.post("/login", async (req, res) => {
    const body = parseOrThrow(LoginRequestSchema, req.body);
    const result = await auth.login(body, clientKey(req));
    if (!result.ok) {
      logger.info("login refused", { outcome: result.code });
      if (result.code === "too_many_attempts") throw tooManyAttempts(result.retryAfterMs);
      throw new ApiError(401, "invalid_credentials");
    }
    await startSession(req, res, result.user.id);
    logger.info("login", { outcome: "ok", userId: result.user.id });
    res.status(200).json(userResponse(result.user));
  });

  // No requireAuth: logging out without a valid session still clears the cookie and succeeds.
  router.post("/logout", async (req, res) => {
    const token = readSessionToken(req.headers.cookie);
    let session: { sessionId: string; userId: string } | undefined;
    if (token !== undefined) {
      try {
        session = (await sessions.resolve(token))?.user;
        await sessions.revoke(token);
      } catch (error) {
        throw new AuthStoreError("logout", error);
      }
    }
    clearSessionCookie(res, config);
    if (session !== undefined) deps.disconnectSession(session.sessionId);
    logger.info("logout", { outcome: "ok", userId: session?.userId });
    res.status(204).end();
  });

  router.get("/me", requireAuth, (_req, res) => {
    const user = getSessionUser(res);
    res.json(
      userResponse({
        id: user.userId,
        username: user.username,
        displayName: user.displayName,
        chefId: user.chefId,
      }),
    );
  });

  return router;
}
