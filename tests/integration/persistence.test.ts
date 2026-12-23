import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiErrorSchema,
  DEFAULT_SETTINGS,
  MatchHistoryResponseSchema,
  ProfileResponseSchema,
  SESSION_COOKIE_NAME,
  type MatchHistoryResponse,
  type MatchResult,
  type SettingsDto,
} from "../../packages/shared/src";
import { assertTestDatabaseUrl, getTestPrisma, resetDatabase } from "./helpers/db";
import { PrismaPg } from "../../apps/server/node_modules/@prisma/adapter-pg";
import { PrismaClient as LoggingPrismaClient } from "../../apps/server/src/generated/prisma/client";
import { HistoryService } from "../../apps/server/src/profile/historyService";
import { encodeCursor } from "../../apps/server/src/profile/cursor";
import { createConsoleLogger } from "../../apps/server/src/util/logger";
import { startTestServer, type TestServer } from "./helpers/testServer";
import { seedUser } from "./helpers/users";

const prisma = getTestPrisma();
let server: TestServer | undefined;

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function start(): Promise<TestServer> {
  server = await startTestServer();
  return server;
}

const VALID_SETTINGS: SettingsDto = {
  audio: { master: 0.5, music: 0.25, sfx: 1 },
  graphics: { quality: "high" },
  keyBindings: { interact: ["KeyF"], moveUp: ["KeyW", "ArrowUp"] },
  language: "vi",
};

describe("profile and settings", () => {
  it("answers 401 on every route without a session", async () => {
    const s = await start();
    const agent = request(s.url);
    const calls = [
      agent.get("/api/profile"),
      agent.patch("/api/profile").set("Origin", s.origin).send({ displayName: "Bob" }),
      agent.get("/api/settings"),
      agent.put("/api/settings").set("Origin", s.origin).send(VALID_SETTINGS),
    ];
    for (const call of await Promise.all(calls)) {
      expect(call.status).toBe(401);
      expect(ApiErrorSchema.parse(call.body).error.code).toBe("unauthorized");
      expect(call.headers["cache-control"]).toBe("no-store");
    }
  });

  it("returns the profile of a new user", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    const res = await request(s.url).get("/api/profile").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = ProfileResponseSchema.parse(res.body);
    expect(body.profile).toEqual({
      userId: user.id,
      username: user.username,
      displayName: user.username,
      chefId: "tomato",
      matchesPlayed: 0,
      ordersCompleted: 0,
      ordersFailed: 0,
      totalScore: 0,
      bestScore: 0,
      totalStars: 0,
    });
    expect(body.levelProgress).toEqual([]);
  });

  it("returns level progress sorted by level id", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    await prisma.levelProgress.createMany({
      data: [
        {
          userId: user.id,
          levelId: "night-market",
          bestScore: 50,
          bestStars: 2,
          matchesCompleted: 3,
        },
        {
          userId: user.id,
          levelId: "floating-restaurant",
          bestScore: 9,
          bestStars: 0,
          matchesCompleted: 1,
        },
      ],
    });
    const res = await request(s.url).get("/api/profile").set("Cookie", cookie);
    expect(res.body.levelProgress).toEqual([
      { levelId: "floating-restaurant", bestScore: 9, bestStars: 0, matchesCompleted: 1 },
      { levelId: "night-market", bestScore: 50, bestStars: 2, matchesCompleted: 3 },
    ]);
  });

  it("trims a patched display name and persists it across a new login", async () => {
    const s = await start();
    const { user, cookie, password } = await seedUser(s);
    const res = await request(s.url)
      .patch("/api/profile")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send({ displayName: "  Chef Bob  " });
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.profile.displayName).toBe("Chef Bob");
    const login = await request(s.url)
      .post("/api/auth/login")
      .set("Origin", s.origin)
      .send({ identifier: user.username, password });
    expect(login.status).toBe(200);
    const fresh = (login.headers["set-cookie"] as unknown as string[])[0]!.split(";")[0]!;
    expect(fresh.startsWith(SESSION_COOKIE_NAME)).toBe(true);
    const again = await request(s.url).get("/api/profile").set("Cookie", fresh);
    expect(again.body.profile.displayName).toBe("Chef Bob");
  });

  it.each(["NFC", "NFD"])("stores a name typed in %s with whole letters", async (form) => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    const composed = "Nguyễn Thị Bích Ngọc".normalize("NFC");
    const res = await request(s.url)
      .patch("/api/profile")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send({ displayName: composed.normalize(form) });
    expect(res.status).toBe(200);
    expect(res.body.profile.displayName).toBe(composed);
    const row = await prisma.playerProfile.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.displayName).toBe(composed);
  });

  it.each([
    [{ displayName: "A" }, { displayName: "too_short" }],
    [{ displayName: "\u200b\u200b" }, { displayName: "invalid_chars" }],
    [{ displayName: "Bob\u0007" }, { displayName: "invalid_chars" }],
    [{ displayName: "x".repeat(25) }, { displayName: "too_long" }],
    [{}, { _form: "required" }],
    [{ chefId: "banana" }, { chefId: "invalid" }],
    [{ displayName: "Bob", extra: 1 }, undefined],
  ])("rejects the patch %j with 400", async (body, fields) => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    const res = await request(s.url)
      .patch("/api/profile")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation");
    if (fields !== undefined) expect(res.body.error.fields).toMatchObject(fields);
    const row = await prisma.playerProfile.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.displayName).toBe(user.username);
    expect(row.chefId).toBe("tomato");
  });

  it("changes the chef and /api/auth/me shows it", async () => {
    const s = await start();
    const { cookie } = await seedUser(s);
    const res = await request(s.url)
      .patch("/api/profile")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send({ chefId: "basil" });
    expect(res.status).toBe(200);
    expect(res.body.profile.chefId).toBe("basil");
    const me = await request(s.url).get("/api/auth/me").set("Cookie", cookie);
    expect(me.body.user.chefId).toBe("basil");
  });

  it("ignores a userId in the body or query: only the session user is addressed", async () => {
    const s = await start();
    const a = await seedUser(s);
    const b = await seedUser(s);
    const res = await request(s.url)
      .patch(`/api/profile?userId=${b.user.id}`)
      .set("Cookie", a.cookie)
      .set("Origin", s.origin)
      .send({ userId: b.user.id });
    expect(res.status).toBe(400);
    const patched = await request(s.url)
      .patch(`/api/profile?userId=${b.user.id}`)
      .set("Cookie", a.cookie)
      .set("Origin", s.origin)
      .send({ displayName: "Only Me" });
    expect(patched.body.profile.userId).toBe(a.user.id);
    const bRow = await prisma.playerProfile.findUniqueOrThrow({ where: { userId: b.user.id } });
    expect(bRow.displayName).toBe(b.user.username);
    const get = await request(s.url)
      .get(`/api/profile?userId=${b.user.id}`)
      .set("Cookie", a.cookie);
    expect(get.body.profile.userId).toBe(a.user.id);
  });

  it("refuses a foreign origin with 403 and changes nothing", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    const patch = await request(s.url)
      .patch("/api/profile")
      .set("Cookie", cookie)
      .set("Origin", "https://evil.example")
      .send({ displayName: "Mallory" });
    expect(patch.status).toBe(403);
    const put = await request(s.url)
      .put("/api/settings")
      .set("Cookie", cookie)
      .set("Origin", "https://evil.example")
      .send(VALID_SETTINGS);
    expect(put.status).toBe(403);
    expect(put.headers["cache-control"]).toBe("no-store");
    const row = await prisma.playerProfile.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.displayName).toBe(user.username);
  });

  it("answers 413 for a body over the limit", async () => {
    const s = await start();
    const { cookie } = await seedUser(s);
    const patch = await request(s.url)
      .patch("/api/profile")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send({ displayName: "x".repeat(20_000) });
    expect(patch.status).toBe(413);
    const put = await request(s.url)
      .put("/api/settings")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send({ ...VALID_SETTINGS, pad: "x".repeat(20_000) });
    expect(put.status).toBe(413);
    expect(put.body.error.code).toBe("payload_too_large");
  });

  it("returns the default settings for a new user", async () => {
    const s = await start();
    const { cookie } = await seedUser(s);
    const res = await request(s.url).get("/api/settings").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({ settings: DEFAULT_SETTINGS });
  });

  it("answers the defaults when the settings row is missing, and creates it on PUT", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    await prisma.playerSettings.delete({ where: { userId: user.id } });
    const get = await request(s.url).get("/api/settings").set("Cookie", cookie);
    expect(get.body.settings).toEqual(DEFAULT_SETTINGS);
    const put = await request(s.url)
      .put("/api/settings")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send(VALID_SETTINGS);
    expect(put.status).toBe(200);
    expect(put.body.settings).toEqual(VALID_SETTINGS);
  });

  it("stores a valid settings object exactly and survives a new login", async () => {
    const s = await start();
    const { user, cookie, password } = await seedUser(s);
    const put = await request(s.url)
      .put("/api/settings")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send(VALID_SETTINGS);
    expect(put.status).toBe(200);
    expect(put.headers["cache-control"]).toBe("no-store");
    expect(put.body).toEqual({ settings: VALID_SETTINGS });
    const login = await request(s.url)
      .post("/api/auth/login")
      .set("Origin", s.origin)
      .send({ identifier: user.username, password });
    const fresh = (login.headers["set-cookie"] as unknown as string[])[0]!.split(";")[0]!;
    const get = await request(s.url).get("/api/settings").set("Cookie", fresh);
    expect(get.body).toEqual({ settings: VALID_SETTINGS });
  });

  const withoutGraphics: Record<string, unknown> = { ...VALID_SETTINGS };
  delete withoutGraphics.graphics;
  it.each<[string, unknown, string | undefined]>([
    [
      "audio out of range",
      { ...VALID_SETTINGS, audio: { master: 1.5, music: 0, sfx: 0 } },
      "audio",
    ],
    ["audio negative", { ...VALID_SETTINGS, audio: { master: -0.1, music: 0, sfx: 0 } }, "audio"],
    ["unknown language", { ...VALID_SETTINGS, language: "fr" }, "language"],
    ["missing graphics", withoutGraphics, "graphics"],
    ["unknown quality", { ...VALID_SETTINGS, graphics: { quality: "ultra" } }, "graphics"],
    [
      "binding not an array",
      { ...VALID_SETTINGS, keyBindings: { interact: "KeyF" } },
      "keyBindings",
    ],
    [
      "three codes",
      { ...VALID_SETTINGS, keyBindings: { interact: ["KeyA", "KeyB", "KeyC"] } },
      "keyBindings",
    ],
    ["empty codes", { ...VALID_SETTINGS, keyBindings: { interact: [] } }, "keyBindings"],
    ["unknown action", { ...VALID_SETTINGS, keyBindings: { fly: ["KeyF"] } }, "keyBindings"],
    ["bad code", { ...VALID_SETTINGS, keyBindings: { interact: ["Key F!"] } }, "keyBindings"],
    ["unknown top key", { ...VALID_SETTINGS, extra: 1 }, undefined],
    ["array body", [], undefined],
  ])("rejects settings with %s and changes nothing", async (_name, body, field) => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    const res = await request(s.url)
      .put("/api/settings")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send(body as object);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation");
    if (field !== undefined) expect(res.body.error.fields[field]).toBeDefined();
    const row = await prisma.playerSettings.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.keyBindings).toEqual({});
    expect(row.language).toBe("en");
  });

  it("falls back to {} for an old-form key binding and keeps the other fields", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    await prisma.playerSettings.update({
      where: { userId: user.id },
      data: {
        audio: { master: 0.1, music: 0.2, sfx: 0.3 },
        graphics: { quality: "low" },
        keyBindings: { interact: "KeyF" },
        language: "vi",
      },
    });
    const res = await request(s.url).get("/api/settings").set("Cookie", cookie);
    expect(res.body.settings).toEqual({
      audio: { master: 0.1, music: 0.2, sfx: 0.3 },
      graphics: { quality: "low" },
      keyBindings: {},
      language: "vi",
    });
  });

  it("falls back to the default for a corrupt stored field only", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    await prisma.playerSettings.update({
      where: { userId: user.id },
      data: { audio: { master: 9 }, language: "vi" },
    });
    const res = await request(s.url).get("/api/settings").set("Cookie", cookie);
    expect(res.body.settings).toEqual({ ...DEFAULT_SETTINGS, language: "vi" });
  });

  it("keeps one user's changes from touching another user's rows", async () => {
    const s = await start();
    const a = await seedUser(s);
    const b = await seedUser(s);
    await request(s.url)
      .patch("/api/profile")
      .set("Cookie", a.cookie)
      .set("Origin", s.origin)
      .send({ displayName: "Alice A", chefId: "mango" });
    await request(s.url)
      .put("/api/settings")
      .set("Cookie", a.cookie)
      .set("Origin", s.origin)
      .send(VALID_SETTINGS);
    const profile = await request(s.url).get("/api/profile").set("Cookie", b.cookie);
    expect(profile.body.profile.displayName).toBe(b.user.username);
    expect(profile.body.profile.chefId).toBe("tomato");
    const settings = await request(s.url).get("/api/settings").set("Cookie", b.cookie);
    expect(settings.body.settings).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps both fields of two parallel patches", async () => {
    const s = await start();
    const { cookie } = await seedUser(s);
    const update = vi.spyOn(s.prisma.playerProfile, "update");
    const [one, two] = await Promise.all([
      request(s.url)
        .patch("/api/profile")
        .set("Cookie", cookie)
        .set("Origin", s.origin)
        .send({ displayName: "Parallel" }),
      request(s.url)
        .patch("/api/profile")
        .set("Cookie", cookie)
        .set("Origin", s.origin)
        .send({ chefId: "peach" }),
    ]);
    expect([one.status, two.status]).toEqual([200, 200]);
    // Each statement carries only its own column: no read-modify-write that could undo the other.
    const written = update.mock.calls.map((call) => Object.keys(call[0].data as object));
    expect(written).toHaveLength(2);
    expect(written).toContainEqual(["displayName"]);
    expect(written).toContainEqual(["chefId"]);
    const res = await request(s.url).get("/api/profile").set("Cookie", cookie);
    expect(res.body.profile.displayName).toBe("Parallel");
    expect(res.body.profile.chefId).toBe("peach");
  });

  it("answers 500 with the generic body when the database fails", async () => {
    const s = await start();
    const { cookie } = await seedUser(s);
    const secret = "SELECT secret FROM somewhere";
    vi.spyOn(s.prisma.playerProfile, "update").mockRejectedValue(new Error(secret));
    vi.spyOn(s.prisma.playerSettings, "findUnique").mockRejectedValue(new Error(secret));
    vi.spyOn(s.prisma.playerSettings, "upsert").mockRejectedValue(new Error(secret));
    vi.spyOn(s.prisma, "$transaction").mockRejectedValue(new Error(secret));
    const calls = [
      request(s.url)
        .patch("/api/profile")
        .set("Cookie", cookie)
        .set("Origin", s.origin)
        .send({ chefId: "basil" }),
      request(s.url).get("/api/settings").set("Cookie", cookie),
      request(s.url)
        .put("/api/settings")
        .set("Cookie", cookie)
        .set("Origin", s.origin)
        .send(VALID_SETTINGS),
      request(s.url).get("/api/profile").set("Cookie", cookie),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(500);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(ApiErrorSchema.parse(res.body).error.code).toBe("internal_error");
      expect(JSON.stringify(res.body)).not.toContain(secret);
    }
  });

  it("keeps database messages, display names and settings out of the logs", async () => {
    const lines: string[] = [];
    server = await startTestServer({
      logger: createConsoleLogger({ includeStack: true, sink: (_l, line) => lines.push(line) }),
    });
    const s = server;
    const { cookie } = await seedUser(s);
    const canary = "CANARY_NAME_7731 CANARYVALUE9942";
    const failure = (): Error => Object.assign(new Error(`bad query ${canary}`), { code: "P1001" });
    vi.spyOn(s.prisma.playerProfile, "update").mockRejectedValue(failure());
    vi.spyOn(s.prisma.playerSettings, "findUnique").mockRejectedValue(failure());
    vi.spyOn(s.prisma.playerSettings, "upsert").mockRejectedValue(failure());
    vi.spyOn(s.prisma, "$transaction").mockRejectedValue(failure());
    const calls = [
      request(s.url)
        .patch("/api/profile")
        .set("Cookie", cookie)
        .set("Origin", s.origin)
        .send({ displayName: "CANARY_NAME_7731" }),
      request(s.url).get("/api/settings").set("Cookie", cookie),
      request(s.url)
        .put("/api/settings")
        .set("Cookie", cookie)
        .set("Origin", s.origin)
        .send({ ...VALID_SETTINGS, keyBindings: { interact: ["CANARYVALUE9942"] } }),
      request(s.url).get("/api/profile").set("Cookie", cookie),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe("internal_error");
    }
    expect(lines.length).toBeGreaterThanOrEqual(4);
    const all = lines.join(String.fromCharCode(10));
    expect(all).not.toContain("CANARY");
    expect(all).not.toContain("bad query");
    expect(all).toContain("P1001");
  });

  it("creates the settings row once for two parallel first PUTs", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    await prisma.playerSettings.delete({ where: { userId: user.id } });
    const put = (body: SettingsDto) =>
      request(s.url).put("/api/settings").set("Cookie", cookie).set("Origin", s.origin).send(body);
    const other: SettingsDto = { ...VALID_SETTINGS, language: "en" };
    const [one, two] = await Promise.all([put(VALID_SETTINGS), put(other)]);
    expect([one.status, two.status]).toEqual([200, 200]);
    expect(await prisma.playerSettings.count({ where: { userId: user.id } })).toBe(1);
    const get = await request(s.url).get("/api/settings").set("Cookie", cookie);
    expect([VALID_SETTINGS, other]).toContainEqual(get.body.settings);
  });

  it("retries as an update when the insert of a first PUT hits a unique violation", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    vi.spyOn(s.prisma.playerSettings, "upsert").mockRejectedValue(
      Object.assign(new Error("unique"), { code: "P2002" }),
    );
    const res = await request(s.url)
      .put("/api/settings")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send(VALID_SETTINGS);
    expect(res.status).toBe(200);
    expect(res.body.settings).toEqual(VALID_SETTINGS);
    const row = await prisma.playerSettings.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.language).toBe("vi");
  });

  it("answers 404 when the profile row is missing", async () => {
    const s = await start();
    const { user, cookie } = await seedUser(s);
    vi.spyOn(s.prisma.playerProfile, "update").mockRejectedValue(
      Object.assign(new Error("gone"), { code: "P2025" }),
    );
    const patch = await request(s.url)
      .patch("/api/profile")
      .set("Cookie", cookie)
      .set("Origin", s.origin)
      .send({ chefId: "basil" });
    expect(patch.status).toBe(404);
    expect(patch.body.error.code).toBe("not_found");
    vi.restoreAllMocks();
    // A real missing row: the session fails closed (401), the service itself answers 404.
    await prisma.playerProfile.delete({ where: { userId: user.id } });
    await expect(s.services.profiles.getProfile(user.id)).rejects.toMatchObject({ status: 404 });
    await expect(
      s.services.profiles.updateProfile(user.id, { chefId: "basil" }),
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it("answers 404 when the profile read finds nothing", async () => {
    const s = await start();
    const { cookie } = await seedUser(s);
    vi.spyOn(s.prisma, "$transaction").mockResolvedValue([null, []] as never);
    const res = await request(s.url).get("/api/profile").set("Cookie", cookie);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });
});

describe("history and progress", () => {
  const LEVEL = "starter-kitchen";
  const OTHER_LEVEL = "double-trouble";
  const CHEFS = ["tomato", "onion", "mushroom", "lettuce"];
  let unique = 0;
  let minute = 0;

  /** A user with a name no other test in a shared database run uses. */
  async function newUser(s: TestServer) {
    unique += 1;
    return seedUser(s, { username: `hist_${process.pid}_${unique}` });
  }

  /** Saves one match through the real service; `endedAt` is `base + minutes` unless given. */
  async function saveMatch(
    s: TestServer,
    userIds: string[],
    opts: {
      endedAt?: Date;
      score?: number;
      stars?: 0 | 1 | 2 | 3;
      levelId?: string;
      matchId?: string;
    } = {},
  ): Promise<MatchResult> {
    minute += 1;
    const endedAt = opts.endedAt ?? new Date(Date.UTC(2026, 2, 1, 10, minute, 0, 250));
    const result: MatchResult = {
      matchId: opts.matchId ?? randomUUID(),
      levelId: opts.levelId ?? LEVEL,
      playerCount: userIds.length,
      score: opts.score ?? 120,
      stars: opts.stars ?? 2,
      starThresholds: [60, 100, 160],
      ordersCompleted: 6,
      ordersFailed: 1,
      tipsTotal: 14,
      bestCombo: 3,
      players: userIds.map((userId, slot) => ({
        userId,
        slot,
        chefId: CHEFS[slot] ?? "tomato",
        displayName: `Chef ${slot}`,
        stats: {
          ordersDelivered: slot + 1,
          itemsChopped: slot + 11,
          itemsCooked: slot + 21,
          dishesWashed: slot + 31,
          itemsThrown: slot + 41,
        },
      })),
    };
    const startedAt = new Date(endedAt.getTime() - 240_000);
    await s.services.results.save(result, startedAt, endedAt);
    return result;
  }

  async function page(
    s: TestServer,
    cookie: string,
    query: Record<string, string | number> = {},
  ): Promise<MatchHistoryResponse> {
    const res = await request(s.url).get("/api/matches").query(query).set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    return MatchHistoryResponseSchema.parse(res.body);
  }

  /** Follows `nextCursor` to the end; returns every page. */
  async function allPages(s: TestServer, cookie: string, limit: number) {
    const pages: MatchHistoryResponse[] = [];
    let cursor: string | undefined;
    do {
      const next = await page(s, cookie, cursor === undefined ? { limit } : { limit, cursor });
      pages.push(next);
      cursor = next.nextCursor ?? undefined;
    } while (cursor !== undefined && pages.length < 50);
    return pages;
  }

  const ids = (response: MatchHistoryResponse): string[] => response.matches.map((m) => m.matchId);

  it("answers 401 without a session", async () => {
    const s = await start();
    const res = await request(s.url).get("/api/matches");
    expect(res.status).toBe(401);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("unauthorized");
  });

  it("returns an empty list for a user with no matches", async () => {
    const s = await start();
    const { cookie } = await newUser(s);
    expect(await page(s, cookie)).toEqual({ matches: [], nextCursor: null });
  });

  it("returns an entry with the asker's own slot, chef and stats and no private data", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    await prisma.playerProfile.update({
      where: { userId: b.user.id },
      data: { displayName: "Bea Chef" },
    });
    await prisma.playerProfile.update({
      where: { userId: a.user.id },
      data: { displayName: "Ann Chef" },
    });
    const saved = await saveMatch(s, [a.user.id, b.user.id]);
    const forA = await page(s, a.cookie);
    const forB = await page(s, b.cookie);
    const entryA = forA.matches[0]!;
    const entryB = forB.matches[0]!;
    expect(entryA).toMatchObject({
      matchId: saved.matchId,
      levelId: LEVEL,
      playerCount: 2,
      finalScore: 120,
      stars: 2,
      ordersCompleted: 6,
      ordersFailed: 1,
      tipsTotal: 14,
      bestCombo: 3,
      slot: 0,
      chefId: "tomato",
      stats: saved.players[0]!.stats,
    });
    expect(entryB).toMatchObject({ slot: 1, chefId: "onion", stats: saved.players[1]!.stats });
    expect(entryA.players).toEqual([
      { userId: a.user.id, displayName: "Ann Chef", slot: 0, chefId: "tomato" },
      { userId: b.user.id, displayName: "Bea Chef", slot: 1, chefId: "onion" },
    ]);
    expect(Date.parse(entryA.endedAt) - Date.parse(entryA.startedAt)).toBe(240_000);
    const text = JSON.stringify(forA);
    for (const secret of [a.user.username, b.user.username, "@example.com", "email"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("saves a one-player match, lists it, and counts it in the player's progress", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    const solo = await saveMatch(s, [a.user.id], { score: 90, stars: 1 });
    expect(solo.playerCount).toBe(1);
    const [entry] = (await page(s, a.cookie)).matches;
    expect(entry).toMatchObject({
      matchId: solo.matchId,
      playerCount: 1,
      finalScore: 90,
      stars: 1,
      slot: 0,
      personalBest: true,
    });
    expect(entry!.players.map((p) => p.userId)).toEqual([a.user.id]);

    // Solo and team matches share one personal best per level.
    const progress = () =>
      prisma.levelProgress.findUniqueOrThrow({
        where: { userId_levelId: { userId: a.user.id, levelId: LEVEL } },
      });
    expect(await progress()).toMatchObject({ bestScore: 90, bestStars: 1, matchesCompleted: 1 });
    await saveMatch(s, [a.user.id, b.user.id], { score: 120, stars: 2 });
    expect(await progress()).toMatchObject({ bestScore: 120, bestStars: 2, matchesCompleted: 2 });
    const lower = await saveMatch(s, [a.user.id], { score: 100, stars: 2 });
    expect(await progress()).toMatchObject({ bestScore: 120, bestStars: 2, matchesCompleted: 3 });
    const newest = (await page(s, a.cookie, { limit: 1 })).matches[0];
    expect(newest).toMatchObject({ matchId: lower.matchId, playerCount: 1, personalBest: false });
  });

  it("pages five matches by two, newest first, with no repeats", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    // Saved out of time order, so the order cannot be the insertion order.
    const at = (m: number) => new Date(Date.UTC(2026, 4, 1, 12, m, 0, 0));
    const saved: MatchResult[] = [];
    for (const m of [3, 1, 5, 2, 4]) {
      saved.push(await saveMatch(s, [a.user.id, b.user.id], { endedAt: at(m) }));
    }
    const newestFirst = [5, 4, 3, 2, 1].map((m) => saved[[3, 1, 5, 2, 4].indexOf(m)]!.matchId);
    const pages = await allPages(s, a.cookie, 2);
    expect(pages.map((p) => p.matches.length)).toEqual([2, 2, 1]);
    expect(pages.flatMap(ids)).toEqual(newestFirst);
    expect(pages[0]!.nextCursor).not.toBeNull();
    expect(pages[1]!.nextCursor).not.toBeNull();
    expect(pages[2]!.nextCursor).toBeNull();
    // An exact multiple: limit 5 returns everything and no cursor; the default limit is 20.
    expect((await page(s, a.cookie, { limit: 5 })).nextCursor).toBeNull();
    expect(ids(await page(s, a.cookie))).toEqual(newestFirst);
  });

  it("shows matches that finished at the same time exactly once each, ordered by id", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    const same = new Date(Date.UTC(2026, 5, 1, 9, 0, 0, 500));
    const saved: MatchResult[] = [];
    for (let i = 0; i < 5; i++) {
      saved.push(await saveMatch(s, [a.user.id, b.user.id], { endedAt: same }));
    }
    const pages = await allPages(s, a.cookie, 2);
    const seen = pages.flatMap(ids);
    expect(seen).toHaveLength(5);
    expect(new Set(seen)).toEqual(new Set(saved.map((m) => m.matchId)));
    expect(seen).toEqual([...seen].sort().reverse());
    // The same holds when the tie spans a page boundary at every size.
    for (const limit of [1, 3, 4]) {
      expect((await allPages(s, a.cookie, limit)).flatMap(ids)).toEqual(seen);
    }
  });

  it("neither skips nor repeats a match when others are saved between pages", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    const at = (m: number) => new Date(Date.UTC(2026, 6, 1, 8, m, 0, 0));
    const saved: MatchResult[] = [];
    for (const m of [1, 2, 3, 4, 5, 6]) {
      saved.push(await saveMatch(s, [a.user.id, b.user.id], { endedAt: at(m) }));
    }
    const byTime = [...saved].reverse().map((m) => m.matchId); // newest first
    const first = await page(s, a.cookie, { limit: 2 });
    expect(ids(first)).toEqual(byTime.slice(0, 2));
    // A newer match and one that falls between the unread ones arrive now.
    const newer = await saveMatch(s, [a.user.id, b.user.id], { endedAt: at(30) });
    const between = await saveMatch(s, [a.user.id, b.user.id], {
      endedAt: new Date(at(3).getTime() + 500),
    });
    const rest: string[] = [];
    let cursor = first.nextCursor;
    while (cursor !== null) {
      const next = await page(s, a.cookie, { limit: 2, cursor });
      rest.push(...ids(next));
      cursor = next.nextCursor;
    }
    expect(new Set(rest).size).toBe(rest.length);
    expect(rest).not.toContain(newer.matchId);
    expect(rest).not.toContain(ids(first)[0]);
    expect(rest).toEqual([byTime[2]!, between.matchId, byTime[3]!, byTime[4]!, byTime[5]!]);
  });

  it("keeps a user's list private and lists a shared match for both with their own flags", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    const c = await newUser(s);
    const soloA = await saveMatch(s, [a.user.id, c.user.id], { score: 200, stars: 3 });
    const shared = await saveMatch(s, [a.user.id, b.user.id], { score: 90, stars: 1 });
    const listB = await page(s, b.cookie);
    expect(ids(listB)).toEqual([shared.matchId]);
    const listA = await page(s, a.cookie);
    expect(ids(listA)).toEqual([shared.matchId, soloA.matchId]);
    expect(listA.matches[0]!.personalBest).toBe(false); // A already had 200 on this level
    expect(listB.matches[0]!.personalBest).toBe(true);
    expect(listA.matches[1]!.personalBest).toBe(true);
    // A cursor taken from A's list reveals nothing of A's matches to B.
    const fromA = await page(s, a.cookie, { limit: 1 });
    expect(fromA.nextCursor).not.toBeNull();
    const withA = await page(s, b.cookie, { cursor: fromA.nextCursor ?? "" });
    expect(withA).toEqual({ matches: [], nextCursor: null });
    const newerCursor = encodeCursor(new Date(Date.UTC(2100, 0, 1)), randomUUID());
    expect(ids(await page(s, b.cookie, { cursor: newerCursor }))).toEqual([shared.matchId]);
  });

  it("rejects a foreign user id, a bad limit and a bad cursor with 400 and no query", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    await saveMatch(s, [a.user.id, b.user.id]);
    const findMany = vi.spyOn(s.prisma.matchParticipant, "findMany");
    const tampered = encodeCursor(new Date(0), randomUUID()).slice(0, -3) + "!!!";
    const cases: Array<[string, Record<string, string>]> = [
      ["_form", { userId: a.user.id }],
      ["limit", { limit: "0" }],
      ["limit", { limit: "51" }],
      ["limit", { limit: "abc" }],
      ["limit", { limit: "1.5" }],
      ["cursor", { cursor: "garbage" }],
      ["cursor", { cursor: tampered }],
      ["cursor", { cursor: "A".repeat(201) }],
      ["cursor", { cursor: "" }],
    ];
    for (const [field, query] of cases) {
      const res = await request(s.url).get("/api/matches").query(query).set("Cookie", b.cookie);
      expect(res.status, JSON.stringify(query)).toBe(400);
      expect(res.headers["cache-control"]).toBe("no-store");
      const error = ApiErrorSchema.parse(res.body).error;
      expect(error.code).toBe("validation");
      expect(Object.keys(error.fields ?? {})).toContain(field);
      const cursor = query.cursor;
      if (cursor !== undefined && cursor !== "")
        expect(JSON.stringify(res.body)).not.toContain(cursor);
    }
    const bad = await request(s.url).get("/api/matches?cursor=garbage").set("Cookie", b.cookie);
    expect(bad.body.error.fields).toEqual({ cursor: "invalid" });
    expect(findMany).not.toHaveBeenCalled();
    // The edge values are accepted.
    expect((await page(s, b.cookie, { limit: 1 })).matches).toHaveLength(1);
    expect((await page(s, b.cookie, { limit: 50 })).matches).toHaveLength(1);
  });

  it("costs the same few queries for a page of any size, with no query per match", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    for (let i = 0; i < 6; i++) await saveMatch(s, [a.user.id, b.user.id]);
    const counterUrl = process.env.DATABASE_URL ?? "";
    assertTestDatabaseUrl(counterUrl);
    const counter = new LoggingPrismaClient({
      adapter: new PrismaPg({ connectionString: counterUrl }),
      log: [{ emit: "event", level: "query" }],
    });
    try {
      let queries = 0;
      counter.$on("query", () => {
        queries += 1;
      });
      const history = new HistoryService({ prisma: counter });
      const counts: number[] = [];
      for (const limit of [1, 2, 6]) {
        queries = 0;
        const result = await history.list(a.user.id, { limit });
        expect(result.matches).toHaveLength(limit);
        counts.push(queries);
      }
      expect(counts[0]).toBe(counts[1]);
      expect(counts[1]).toBe(counts[2]);
      expect(counts[0]).toBeLessThanOrEqual(5);
    } finally {
      await counter.$disconnect();
    }
  });

  it("reports progress on the profile after real saves", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    const profileOf = async (cookie: string) =>
      ProfileResponseSchema.parse(
        (await request(s.url).get("/api/profile").set("Cookie", cookie)).body,
      );
    await saveMatch(s, [a.user.id, b.user.id], { score: 100, stars: 1 });
    let body = await profileOf(a.cookie);
    expect(body.profile).toMatchObject({
      matchesPlayed: 1,
      bestScore: 100,
      totalStars: 1,
      ordersCompleted: 6,
      ordersFailed: 1,
      totalScore: 100,
    });
    expect(body.levelProgress).toEqual([
      { levelId: LEVEL, bestScore: 100, bestStars: 1, matchesCompleted: 1 },
    ]);
    // A better match on the same level, and one on another level.
    await saveMatch(s, [a.user.id, b.user.id], { score: 250, stars: 3 });
    await saveMatch(s, [a.user.id, b.user.id], { score: 40, stars: 0, levelId: OTHER_LEVEL });
    await saveMatch(s, [a.user.id, b.user.id], { score: 80, stars: 1 }); // worse: changes no best
    body = await profileOf(a.cookie);
    expect(body.profile).toMatchObject({
      matchesPlayed: 4,
      bestScore: 250,
      totalStars: 3,
      totalScore: 100 + 250 + 40 + 80,
    });
    expect(body.levelProgress).toEqual([
      { levelId: OTHER_LEVEL, bestScore: 40, bestStars: 0, matchesCompleted: 1 },
      { levelId: LEVEL, bestScore: 250, bestStars: 3, matchesCompleted: 3 },
    ]);
    // The other player has the same progress; a third user has none.
    expect((await profileOf(b.cookie)).profile.bestScore).toBe(250);
    const c = await newUser(s);
    expect((await profileOf(c.cookie)).levelProgress).toEqual([]);
    expect((await page(s, a.cookie)).matches).toHaveLength(4);
  });

  it("keeps a match in the other player's history after an account is deleted", async () => {
    const s = await start();
    const a = await newUser(s);
    const b = await newUser(s);
    const saved = await saveMatch(s, [a.user.id, b.user.id]);
    await prisma.user.delete({ where: { id: b.user.id } });
    const list = await page(s, a.cookie);
    expect(ids(list)).toEqual([saved.matchId]);
    expect(list.matches[0]!.players.map((p) => p.userId)).toEqual([a.user.id]);
    expect(await prisma.match.count({ where: { id: saved.matchId } })).toBe(1);
  });

  it("answers 500 without leaking a database message into the response or the logs", async () => {
    const lines: string[] = [];
    server = await startTestServer({
      logger: createConsoleLogger({ includeStack: true, sink: (_l, line) => lines.push(line) }),
    });
    const s = server;
    const a = await newUser(s);
    const failure = Object.assign(new Error("bad query CANARY_HISTORY_5521"), { code: "P1001" });
    vi.spyOn(s.prisma.matchParticipant, "findMany").mockRejectedValue(failure);
    const res = await request(s.url).get("/api/matches").set("Cookie", a.cookie);
    expect(res.status).toBe(500);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(ApiErrorSchema.parse(res.body).error.code).toBe("internal_error");
    expect(JSON.stringify(res.body)).not.toContain("CANARY");
    expect(lines.length).toBeGreaterThanOrEqual(1);
    const all = lines.join(String.fromCharCode(10));
    expect(all).not.toContain("CANARY");
    expect(all).not.toContain("bad query");
    expect(all).not.toContain(a.user.username);
    expect(all).toContain("P1001");
  });
});
