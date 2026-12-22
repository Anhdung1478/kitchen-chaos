import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getTestPrisma, resetDatabase } from "./helpers/db";

const prisma = getTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const alice = {
  username: "Alice_01",
  usernameLower: "alice_01",
  email: "alice@example.com",
  passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
};

describe("database", () => {
  it("inserts a user and reads it back", async () => {
    const created = await prisma.user.create({ data: alice });
    const found = await prisma.user.findUnique({ where: { usernameLower: "alice_01" } });
    expect(found).not.toBeNull();
    expect(found?.id).toBe(created.id);
    expect(found?.username).toBe("Alice_01");
    expect(found?.email).toBe("alice@example.com");
  });

  it("rejects a second user whose username differs only in letter case", async () => {
    await prisma.user.create({ data: alice });
    await expect(
      prisma.user.create({
        data: { ...alice, username: "ALICE_01", email: "other@example.com" },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("enforces the raw-SQL check constraints", async () => {
    await expect(
      prisma.user.create({ data: { ...alice, usernameLower: "someone_else" } }),
    ).rejects.toThrow(/user_username_lower_chk/);
    await expect(
      prisma.match.create({
        data: {
          id: "00000000-0000-4000-8000-000000000001",
          levelId: "starter-kitchen",
          playerCount: 5,
          startedAt: new Date("2026-01-01T10:00:00Z"),
          endedAt: new Date("2026-01-01T10:04:00Z"),
          finalScore: 100,
          stars: 1,
          ordersCompleted: 5,
          ordersFailed: 0,
        },
      }),
    ).rejects.toThrow(/match_player_count_chk/);
  });

  describe("every check constraint refuses a violating row, by name", () => {
    const MATCH_ID = "00000000-0000-4000-8000-000000000002";
    const validMatch = {
      id: MATCH_ID,
      levelId: "starter-kitchen",
      playerCount: 2,
      startedAt: new Date("2026-01-01T10:00:00Z"),
      endedAt: new Date("2026-01-01T10:04:00Z"),
      finalScore: 100,
      stars: 1,
      ordersCompleted: 5,
      ordersFailed: 0,
    };

    it.each([1, 2, 3, 4])("accepts a match of %i players", async (playerCount) => {
      await prisma.match.create({ data: { ...validMatch, playerCount } });
      expect(await prisma.match.findUnique({ where: { id: MATCH_ID } })).toMatchObject({
        playerCount,
      });
    });

    async function aliceId(): Promise<string> {
      return (await prisma.user.create({ data: alice })).id;
    }

    const cases: [string, string, () => Promise<unknown>][] = [
      [
        "match_player_count_chk",
        "four is the most players",
        () => prisma.match.create({ data: { ...validMatch, playerCount: 5 } }),
      ],
      [
        "match_player_count_chk",
        "one is the fewest players",
        () => prisma.match.create({ data: { ...validMatch, playerCount: 0 } }),
      ],
      [
        "match_stars_chk",
        "stars above three",
        () => prisma.match.create({ data: { ...validMatch, stars: 4 } }),
      ],
      [
        "match_stars_chk",
        "negative stars",
        () => prisma.match.create({ data: { ...validMatch, stars: -1 } }),
      ],
      [
        "match_score_chk",
        "negative final score",
        () => prisma.match.create({ data: { ...validMatch, finalScore: -1 } }),
      ],
      [
        "match_orders_chk",
        "negative completed orders",
        () => prisma.match.create({ data: { ...validMatch, ordersCompleted: -1 } }),
      ],
      [
        "match_orders_chk",
        "negative failed orders",
        () => prisma.match.create({ data: { ...validMatch, ordersFailed: -1 } }),
      ],
      [
        "match_time_chk",
        "a match that ends before it starts",
        () =>
          prisma.match.create({
            data: { ...validMatch, endedAt: new Date("2026-01-01T09:59:59.999Z") },
          }),
      ],
      [
        "participant_slot_chk",
        "slot four",
        async () => {
          const userId = await aliceId();
          await prisma.match.create({ data: validMatch });
          return prisma.matchParticipant.create({
            data: { matchId: MATCH_ID, userId, slot: 4, chefId: "tomato" },
          });
        },
      ],
      [
        "participant_slot_chk",
        "negative slot",
        async () => {
          const userId = await aliceId();
          await prisma.match.create({ data: validMatch });
          return prisma.matchParticipant.create({
            data: { matchId: MATCH_ID, userId, slot: -1, chefId: "tomato" },
          });
        },
      ],
      [
        "progress_stars_chk",
        "best stars above three",
        async () =>
          prisma.levelProgress.create({
            data: { userId: await aliceId(), levelId: "starter-kitchen", bestStars: 4 },
          }),
      ],
      [
        "progress_stars_chk",
        "negative best stars",
        async () =>
          prisma.levelProgress.create({
            data: { userId: await aliceId(), levelId: "starter-kitchen", bestStars: -1 },
          }),
      ],
      [
        "progress_score_chk",
        "negative best score",
        async () =>
          prisma.levelProgress.create({
            data: { userId: await aliceId(), levelId: "starter-kitchen", bestScore: -1 },
          }),
      ],
      [
        "user_username_lower_chk",
        "a lowercase copy that differs from the username",
        () => prisma.user.create({ data: { ...alice, usernameLower: "someone_else" } }),
      ],
      [
        "user_username_lower_chk",
        "a lowercase copy that is not lowercase",
        () => prisma.user.create({ data: { ...alice, usernameLower: "Alice_01" } }),
      ],
      [
        "user_email_lower_chk",
        "an e-mail with capitals",
        () => prisma.user.create({ data: { ...alice, email: "Alice@Example.com" } }),
      ],
      ...[-1, 6].map((tries): [string, string, () => Promise<unknown>] => [
        "password_reset_tries_chk",
        `${tries} tries`,
        async () =>
          prisma.passwordReset.create({
            data: {
              userId: await aliceId(),
              codeHash: "x",
              tries,
              createdAt: new Date("2026-01-01T10:00:00Z"),
              expiresAt: new Date("2026-01-01T10:10:00Z"),
            },
          }),
      ]),
      ...[{}, { codeHash: "x", tokenHash: "a".repeat(64) }].map(
        (secrets): [string, string, () => Promise<unknown>] => [
          "password_reset_secret_chk",
          `a reset with ${Object.keys(secrets).length} secrets`,
          async () =>
            prisma.passwordReset.create({
              data: {
                userId: await aliceId(),
                createdAt: new Date("2026-01-01T10:00:00Z"),
                expiresAt: new Date("2026-01-01T10:10:00Z"),
                ...secrets,
              },
            }),
        ],
      ),
    ];

    it.each(cases)("%s refuses %s", async (name, _what, insert) => {
      await expect(insert()).rejects.toThrow(new RegExp(`\\b${name}\\b`));
      // The refused row itself was not stored.
      expect(await prisma.matchParticipant.count()).toBe(0);
      expect(await prisma.levelProgress.count()).toBe(0);
      expect(await prisma.match.count()).toBe(name.startsWith("participant") ? 1 : 0);
    });

    it("the twelve constraints named in the migrations are exactly the twelve under test", async () => {
      const rows = await prisma.$queryRawUnsafe<{ conname: string }[]>(
        "SELECT conname FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace ORDER BY conname",
      );
      const found = rows.map((r) => r.conname);
      expect(found).toHaveLength(12);
      expect([...new Set(cases.map(([name]) => name))].sort()).toEqual(found);
    });

    it("one valid row per table is accepted (the control)", async () => {
      const user = await prisma.user.create({ data: alice });
      await prisma.playerProfile.create({ data: { userId: user.id, displayName: "Alice" } });
      await prisma.playerSettings.create({ data: { userId: user.id } });
      await prisma.session.create({
        data: {
          userId: user.id,
          tokenHash: "a".repeat(64),
          expiresAt: new Date("2026-02-01T00:00:00Z"),
        },
      });
      await prisma.match.create({ data: validMatch });
      await prisma.matchParticipant.create({
        data: { matchId: MATCH_ID, userId: user.id, slot: 3, chefId: "tomato" },
      });
      await prisma.levelProgress.create({
        data: { userId: user.id, levelId: "starter-kitchen", bestScore: 0, bestStars: 3 },
      });
      // The edges the constraints allow: stars 0 and 3, four players, a match of zero length.
      await prisma.match.create({
        data: {
          ...validMatch,
          id: "00000000-0000-4000-8000-000000000003",
          playerCount: 4,
          stars: 3,
          finalScore: 0,
          endedAt: validMatch.startedAt,
        },
      });

      expect(await prisma.user.count()).toBe(1);
      expect(await prisma.playerProfile.count()).toBe(1);
      expect(await prisma.playerSettings.count()).toBe(1);
      expect(await prisma.session.count()).toBe(1);
      expect(await prisma.match.count()).toBe(2);
      expect(await prisma.matchParticipant.count()).toBe(1);
      expect(await prisma.levelProgress.count()).toBe(1);
    });
  });
});
