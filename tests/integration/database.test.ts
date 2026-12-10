import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient } from "../../apps/server/src/db/prisma";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set for the integration tests.");
}
const prisma = createPrismaClient(databaseUrl);

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "MatchParticipant", "Match", "LevelProgress", "Session", "PlayerSettings", "PlayerProfile", "User" CASCADE',
  );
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
});
