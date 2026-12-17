import { SESSION_COOKIE_NAME, type ProfileDto } from "@kc/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createRequireAuth } from "../auth/middleware";
import { createErrorHandler } from "../http/errors";
import { silentLogger } from "../util/logger";
import { createUnitTestDeps } from "../testing/deps";
import { createProfileRouter } from "./routes";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const COOKIE = `${SESSION_COOKIE_NAME}=${"a".repeat(43)}`;

const STORED: ProfileDto = {
  userId: USER_ID,
  username: "chef",
  displayName: "Stored Name",
  chefId: "mango",
  matchesPlayed: 0,
  ordersCompleted: 0,
  ordersFailed: 0,
  totalScore: 0,
  bestScore: 0,
  totalStars: 0,
};

function appWith(profileUpdated: (userId: string, profile: ProfileDto) => void) {
  const { config } = createUnitTestDeps();
  const sessions = {
    resolve: () =>
      Promise.resolve({
        user: {
          sessionId: "s1",
          userId: USER_ID,
          username: "chef",
          displayName: "Old",
          chefId: "tomato",
        },
        expiresAt: new Date(0),
        refreshed: false,
      }),
  };
  const updateProfile = vi.fn().mockResolvedValue(STORED);
  const app = express();
  app.use(express.json());
  app.use(
    "/api",
    createProfileRouter({
      profiles: { updateProfile } as never,
      history: {} as never,
      requireAuth: createRequireAuth({ sessions: sessions as never, config }),
      profileUpdated,
    }),
  );
  app.use(createErrorHandler(silentLogger));
  return { app, updateProfile };
}

describe("PATCH /api/profile", () => {
  it("tells the callback the stored profile, not the request body", async () => {
    const profileUpdated = vi.fn();
    const { app } = appWith(profileUpdated);
    const res = await request(app)
      .patch("/api/profile")
      .set("Cookie", COOKIE)
      .send({ displayName: "  Requested  " });
    expect(res.status).toBe(200);
    expect(profileUpdated).toHaveBeenCalledTimes(1);
    expect(profileUpdated).toHaveBeenCalledWith(USER_ID, STORED);
  });

  it("still answers 200 with the normal body when the callback throws", async () => {
    const { app } = appWith(() => {
      throw new Error("boom");
    });
    const res = await request(app)
      .patch("/api/profile")
      .set("Cookie", COOKIE)
      .send({ chefId: "mango" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ profile: STORED });
  });
});
