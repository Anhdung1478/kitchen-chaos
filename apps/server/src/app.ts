import express, { type Express } from "express";
import helmet from "helmet";
import { LIMITS } from "./config/limits";
import type { ServerDeps } from "./deps";
import { createErrorHandler, notFound } from "./http/errors";
import type { Services } from "./services";

/** Builds the Express application: security headers, JSON parsing, the API routes and errors. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by the tasks that add services
export function createApp(deps: ServerDeps, _services: Services): Express {
  const app = express();
  if (deps.config.trustProxyHops > 0) {
    app.set("trust proxy", deps.config.trustProxyHops);
  }
  app.use(helmet());
  app.use(express.json({ limit: LIMITS.jsonBodyBytes }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api", notFound);
  app.use(createErrorHandler(deps.logger));
  return app;
}
