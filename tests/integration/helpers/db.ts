import { createPrismaClient, type PrismaClient } from "../../../apps/server/src/db/prisma";

const TEST_DATABASE_SUFFIX = "_test";

function assertTestDatabaseName(name: string, where: string): void {
  if (!name.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `${where}: refusing to use database "${name}": its name must end with "${TEST_DATABASE_SUFFIX}". ` +
        "Check DATABASE_URL / TEST_DATABASE_URL.",
    );
  }
}

/** Throws unless the database named in `url` ends with `_test`. */
export function assertTestDatabaseUrl(url: string): void {
  let name: string;
  try {
    name = decodeURIComponent(new URL(url).pathname.slice(1));
  } catch {
    throw new Error(
      'DATABASE_URL is not a valid URL; the test database name must end with "_test".',
    );
  }
  assertTestDatabaseName(name, "DATABASE_URL");
}

let client: PrismaClient | undefined;

/** One Prisma client per test file (each file gets its own module instance). Tests disconnect it. */
export function getTestPrisma(): PrismaClient {
  if (client === undefined) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set for the integration tests.");
    assertTestDatabaseUrl(url);
    client = createPrismaClient(url);
  }
  return client;
}

/** Empties every table. Refuses to run against a database whose name does not end with `_test`. */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRawUnsafe<{ current_database: string }[]>(
    "SELECT current_database()",
  );
  assertTestDatabaseName(rows[0]?.current_database ?? "", "resetDatabase");
  await prisma.$executeRawUnsafe(
    'TRUNCATE "MatchParticipant", "Match", "LevelProgress", "Session", "PasswordReset", "PlayerSettings", "PlayerProfile", "User" CASCADE',
  );
}
