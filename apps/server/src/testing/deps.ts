import type { ServerDeps } from "../deps";
import { createStaticCatalog } from "../content/catalog";
import { createPrismaClient } from "../db/prisma";
import { FakeEngine } from "../match/fakeEngine";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { systemRandom } from "../util/random";
import { MemoryMailer } from "./memoryMailer";

/** Dependencies for unit tests that never touch the database (the Prisma client connects lazily). */
export function createUnitTestDeps(): ServerDeps {
  const databaseUrl = "postgresql://unit:unit@127.0.0.1:1/unit_test";
  return {
    config: {
      nodeEnv: "test",
      port: 0,
      databaseUrl,
      trustProxyHops: 0,
      extraOrigins: [],
      cookieSecure: false,
      testMatchSeconds: null,
      webDistDir: null,
      unlockAllStages: false,
      mail: null,
    },
    prisma: createPrismaClient(databaseUrl),
    clock: new ManualClock(),
    random: systemRandom,
    logger: silentLogger,
    catalog: createStaticCatalog("test"),
    engine: new FakeEngine(),
    mailer: new MemoryMailer(),
  };
}
