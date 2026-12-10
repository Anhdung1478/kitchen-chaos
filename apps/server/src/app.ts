import express, { type Express } from "express";
import helmet from "helmet";

/** Largest accepted JSON request body (architecture.md §4). */
export const JSON_BODY_LIMIT = "16kb";

/** Builds the Express application: security headers, JSON parsing and the API routes. */
export function createApp(): Express {
  const app = express();
  app.use(helmet());
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  return app;
}
