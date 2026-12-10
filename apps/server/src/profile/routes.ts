import {
  MatchHistoryQuerySchema,
  UpdateProfileRequestSchema,
  UpdateSettingsRequestSchema,
  type MatchHistoryResponse,
  type ProfileResponse,
  type SettingsResponse,
  type UpdateProfileResponse,
} from "@kc/shared";
import { Router, type RequestHandler } from "express";
import { getSessionUser } from "../auth/middleware";
import { parseOrThrow } from "../http/errors";
import type { HistoryService } from "./historyService";
import type { ProfileService } from "./profileService";

/** `/api/profile`, `/api/settings` and `/api/matches` (mounted on `/api`); the user id comes only from the session. */
export function createProfileRouter(deps: {
  profiles: ProfileService;
  history: HistoryService;
  requireAuth: RequestHandler;
}): Router {
  const { profiles, history, requireAuth } = deps;
  const router = Router();

  router.get("/profile", requireAuth, async (_req, res) => {
    const body: ProfileResponse = await profiles.getProfile(getSessionUser(res).userId);
    res.json(body);
  });

  router.patch("/profile", requireAuth, async (req, res) => {
    const patch = parseOrThrow(UpdateProfileRequestSchema, req.body);
    const profile = await profiles.updateProfile(getSessionUser(res).userId, patch);
    const body: UpdateProfileResponse = { profile };
    res.json(body);
  });

  router.get("/settings", requireAuth, async (_req, res) => {
    const body: SettingsResponse = {
      settings: await profiles.getSettings(getSessionUser(res).userId),
    };
    res.json(body);
  });

  router.put("/settings", requireAuth, async (req, res) => {
    const settings = parseOrThrow(UpdateSettingsRequestSchema, req.body);
    const body: SettingsResponse = {
      settings: await profiles.putSettings(getSessionUser(res).userId, settings),
    };
    res.json(body);
  });

  router.get("/matches", requireAuth, async (req, res) => {
    const query = parseOrThrow(MatchHistoryQuerySchema, req.query);
    const body: MatchHistoryResponse = await history.list(getSessionUser(res).userId, query);
    res.json(body);
  });

  return router;
}
