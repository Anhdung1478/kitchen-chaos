import {
  MatchHistoryQuerySchema,
  UpdateProfileRequestSchema,
  UpdateSettingsRequestSchema,
  type MatchHistoryResponse,
  type ProfileDto,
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
  /** Told after a successful PATCH so a live socket can use the new values; a throw is ignored. MUST be synchronous (a returned promise is not awaited). */
  profileUpdated?: (userId: string, profile: ProfileDto) => void;
}): Router {
  const { profiles, history, requireAuth, profileUpdated } = deps;
  const router = Router();

  router.get("/profile", requireAuth, async (_req, res) => {
    const body: ProfileResponse = await profiles.getProfile(getSessionUser(res).userId);
    res.json(body);
  });

  router.patch("/profile", requireAuth, async (req, res) => {
    const patch = parseOrThrow(UpdateProfileRequestSchema, req.body);
    const { userId } = getSessionUser(res);
    const profile = await profiles.updateProfile(userId, patch);
    try {
      profileUpdated?.(userId, profile);
    } catch {
      // the stored profile is saved; a live socket that missed it catches up on its next connect
    }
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
