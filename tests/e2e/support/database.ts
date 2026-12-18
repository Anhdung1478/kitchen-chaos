import { createPrismaClient } from "../../../apps/server/src/db/prisma";
import { resolveTestDatabaseUrl } from "./environment";

// Direct writes to the e2e database, for states a browser cannot reach on its own. Only ever
// kitchen_chaos_test: resolveTestDatabaseUrl refuses any other database.

/**
 * Makes every session of the user expired (expiresAt a second ago), as if its 14 days had run out:
 * the browser keeps its cookie, and the server must refuse it. Returns how many sessions changed.
 */
export async function expireSessions(userId: string): Promise<number> {
  const prisma = createPrismaClient(resolveTestDatabaseUrl());
  try {
    const { count } = await prisma.session.updateMany({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    return count;
  } finally {
    await prisma.$disconnect();
  }
}
