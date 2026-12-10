import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiErrorSchema,
  DEFAULT_SETTINGS,
  ProfileResponseSchema,
  SESSION_COOKIE_NAME,
  type SettingsDto,
} from "../../packages/shared/src";
import { getTestPrisma, resetDatabase } from "./helpers/db";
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

  it.each([
    [{ displayName: "A" }, { displayName: "too_short" }],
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
