import type { ProfileDto } from "@kc/shared";
import express, { type Express } from "express";
import { noStore } from "./auth/cookies";
import { createSameOriginMiddleware } from "./auth/origin";
import { createRequireAuth } from "./auth/middleware";
import { createAuthRouter } from "./auth/routes";
import { LIMITS } from "./config/limits";
import type { ServerDeps } from "./deps";
import { createErrorHandler, notFound } from "./http/errors";
import { securityHeaders } from "./http/securityHeaders";
import { createWebAppRouter } from "./http/webApp";
import { createProfileRouter } from "./profile/routes";
import type { Services } from "./services";

export interface AppOptions {
  /**
   * Disconnects every live socket of a session after logout revoked it. It should be synchronous;
   * a throw or a rejected promise is logged and the logout still succeeds.
   */
  disconnectSession?: (sessionId: string) => void;
  /**
   * Disconnects a user's live socket after a password reset deleted all of the user's sessions,
   * given here so that a handshake in progress with one of them is refused too. Same rules as
   * `disconnectSession`.
   */
  disconnectUser?: (userId: string, sessionIds: readonly string[]) => void;
  /**
   * Tells the user's live socket (if any) the profile a PATCH just stored, so the next room it
   * creates or joins uses the new chef and display name. MUST be synchronous: a returned promise is
   * not awaited. A throw is ignored.
   */
  profileUpdated?: (userId: string, profile: ProfileDto) => void;
}

/**
 * Builds the Express application: security headers, origin check, JSON parsing, API routes, the
 * built web app when configured, errors.
 */
export function createApp(deps: ServerDeps, services: Services, options: AppOptions = {}): Express {
  const app = express();
  if (deps.config.trustProxyHops > 0) {
    app.set("trust proxy", deps.config.trustProxyHops);
  }
  app.use(securityHeaders());
  // First, so the origin check's 403 and the body parser's 400 and 413 on these routes have it too.
  app.use("/api/auth", noStore);
  app.use(["/api/profile", "/api/settings", "/api/matches"], noStore);
  // Before the body parser: a foreign request is refused without its body being read.
  app.use(createSameOriginMiddleware(deps.config));
  app.use(express.json({ limit: LIMITS.jsonBodyBytes }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use(
    "/api/auth",
    createAuthRouter({
      auth: services.auth,
      passwordReset: services.passwordReset,
      sessions: services.sessions,
      config: deps.config,
      logger: deps.logger,
      // No sockets yet: Task 12 (socket authentication) supplies the real one.
      disconnectSession: options.disconnectSession ?? (() => undefined),
      disconnectUser: options.disconnectUser ?? (() => undefined),
    }),
  );

  app.use(
    "/api",
    createProfileRouter({
      profiles: services.profiles,
      history: services.history,
      requireAuth: createRequireAuth({ sessions: services.sessions, config: deps.config }),
      profileUpdated: options.profileUpdated,
    }),
  );

  app.use("/api", notFound);
  // Production only (webDistDir is null otherwise): in development and tests Vite serves the app.
  if (deps.config.webDistDir !== null) {
    app.use(createWebAppRouter(deps.config.webDistDir));
  }
  app.use(createErrorHandler(deps.logger));
  return app;
}
