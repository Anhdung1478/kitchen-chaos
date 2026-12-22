import {
  LoginRequestSchema,
  PasswordResetConfirmRequestSchema,
  PasswordResetRequestSchema,
  PasswordResetVerifyRequestSchema,
  RegisterRequestSchema,
  type PasswordResetVerifyResponse,
  type UserDto,
  type UserResponse,
} from "@kc/shared";
import { Router, type Request, type Response } from "express";
import type { AppConfig } from "../config/env";
import { ApiError, parseOrThrow, type ApiFieldCode } from "../http/errors";
import type { Logger } from "../util/logger";
import { addressKey } from "./addressKey";
import { AuthStoreError, type AuthService, type RegisterResult } from "./authService";
import { clearSessionCookie, noStore, readSessionToken, setSessionCookie } from "./cookies";
import { createRequireAuth, getSessionUser } from "./middleware";
import type { PasswordResetService } from "./passwordResetService";
import { isWellFormedToken, PasswordChangedError, type SessionService } from "./sessionService";

export interface AuthRouterDeps {
  auth: AuthService;
  passwordReset: PasswordResetService;
  sessions: SessionService;
  config: AppConfig;
  logger: Logger;
  /**
   * Disconnects every live socket of a session; called after a logout revoked it. It should be
   * synchronous. A throw, or a rejected promise if it returns one, is logged (the error's class
   * only) and the logout still succeeds.
   */
  disconnectSession: (sessionId: string) => void;
  /**
   * Disconnects the user's live socket after a password reset deleted all of the user's sessions.
   * A throw or a rejected promise is handled as for `disconnectSession`.
   */
  disconnectUser: (userId: string) => void;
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

/** The class of a thrown value, the only part of an error from outside that is logged. */
function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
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
  const { auth, passwordReset, sessions, config, logger } = deps;
  const requireAuth = createRequireAuth({ sessions, config });
  const router = Router();
  // Every answer of these routes, errors included, carries user data or a session cookie.
  router.use(noStore);

  /** Runs `disconnect`; a failure, synchronous or a rejected promise, is only logged. */
  function disconnectSafely(disconnect: () => unknown): void {
    const logFailure = (error: unknown) => {
      logger.error("disconnecting a logged-out session failed", { errorClass: errorClass(error) });
    };
    try {
      const result = disconnect();
      if (result instanceof Promise) result.catch(logFailure);
    } catch (error) {
      logFailure(error);
    }
  }

  /**
   * Revokes the session cookie the client presented, if any, then starts a new session. A password
   * reset that finished since the password was checked makes it a failed login.
   */
  async function startSession(
    req: Request,
    res: Response,
    { user, passwordHash }: { user: UserDto; passwordHash: string },
  ): Promise<void> {
    const presented = readSessionToken(req.headers.cookie);
    let token: string;
    try {
      if (presented !== undefined) await sessions.revoke(presented);
      ({ token } = await sessions.create(user.id, passwordHash));
    } catch (error) {
      if (error instanceof PasswordChangedError) {
        logger.info("login refused", { outcome: "password_changed", userId: user.id });
        throw new ApiError(401, "invalid_credentials");
      }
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
    await startSession(req, res, result);
    logger.info("registration", { outcome: "ok", userId: result.user.id });
    res.status(201).json(userResponse(result.user));
  });

  router.post("/login", async (req, res) => {
    // An account made earlier may have a control character in its password: it is only compared.
    const body = parseOrThrow(LoginRequestSchema, req.body, { anyText: ["password"] });
    const result = await auth.login(body, clientKey(req));
    if (!result.ok) {
      logger.info("login refused", { outcome: result.code });
      if (result.code === "too_many_attempts") throw tooManyAttempts(result.retryAfterMs);
      throw new ApiError(401, "invalid_credentials");
    }
    await startSession(req, res, result);
    logger.info("login", { outcome: "ok", userId: result.user.id });
    res.status(200).json(userResponse(result.user));
  });

  // No requireAuth: logging out without a valid session still clears the cookie and succeeds.
  router.post("/logout", async (req, res) => {
    const token = readSessionToken(req.headers.cookie);
    let session: { sessionId: string; userId: string } | undefined;
    // A value that is not shaped like a token cannot match a session: no database work for it.
    if (token !== undefined && isWellFormedToken(token)) {
      try {
        session = (await sessions.resolve(token))?.user;
        await sessions.revoke(token);
      } catch (error) {
        throw new AuthStoreError("logout", error);
      }
    }
    clearSessionCookie(res, config);
    if (session !== undefined) {
      const { sessionId } = session;
      disconnectSafely(() => deps.disconnectSession(sessionId));
    }
    logger.info("logout", { outcome: "ok", userId: session?.userId });
    res.status(204).end();
  });

  router.post("/password-reset/request", async (req, res) => {
    const body = parseOrThrow(PasswordResetRequestSchema, req.body);
    const result = await passwordReset.request(body, clientKey(req));
    if (!result.ok) {
      logger.info("password reset request refused", { outcome: result.code });
      if (result.code === "too_many_attempts") throw tooManyAttempts(result.retryAfterMs);
      throw new ApiError(result.code === "email_not_found" ? 404 : 503, result.code);
    }
    logger.info("password reset request", { outcome: "accepted" });
    res.status(202).json({});
  });

  router.post("/password-reset/verify", async (req, res) => {
    const body = parseOrThrow(PasswordResetVerifyRequestSchema, req.body);
    const result = await passwordReset.verify(body, clientKey(req));
    if (!result.ok) {
      logger.info("password reset code refused", { outcome: result.code });
      if (result.code === "too_many_attempts") throw tooManyAttempts(result.retryAfterMs);
      throw new ApiError(400, "invalid_reset_code");
    }
    logger.info("password reset code", { outcome: "ok", userId: result.userId });
    const answer: PasswordResetVerifyResponse = { resetToken: result.resetToken };
    res.status(200).json(answer);
  });

  // Neither sets nor clears a cookie: the player logs in again, and a cookie the browser presents
  // may belong to another account.
  router.post("/password-reset/confirm", async (req, res) => {
    const body = parseOrThrow(PasswordResetConfirmRequestSchema, req.body);
    const result = await passwordReset.confirm(body, clientKey(req));
    if (!result.ok) {
      logger.info("password reset refused", { outcome: result.code });
      if (result.code === "too_many_attempts") throw tooManyAttempts(result.retryAfterMs);
      if (result.code === "same_as_username") {
        throw new ApiError(400, "validation", undefined, { newPassword: "same_as_username" });
      }
      throw new ApiError(400, "invalid_reset_code");
    }
    const { userId } = result;
    disconnectSafely(() => deps.disconnectUser(userId));
    logger.info("password reset", { outcome: "ok", userId });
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
