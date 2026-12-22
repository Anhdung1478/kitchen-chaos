import { startServer, type RunningServer } from "../../../apps/server/src/bootstrap";
import type { AppConfig } from "../../../apps/server/src/config/env";
import { createStaticCatalog } from "../../../apps/server/src/content/catalog";
import type { ServerDeps } from "../../../apps/server/src/deps";
import type { PrismaClient } from "../../../apps/server/src/db/prisma";
import { FakeEngine } from "../../../apps/server/src/match/fakeEngine";
import { MemoryMailer } from "../../../apps/server/src/testing/memoryMailer";
import { ManualClock } from "../../../apps/server/src/time/manualClock";
import { silentLogger } from "../../../apps/server/src/util/logger";
import { systemRandom } from "../../../apps/server/src/util/random";
import { getTestPrisma } from "./db";

export interface TestServer extends RunningServer {
  url: string;
  /** What a browser on the server's own page would send as `Origin`. */
  origin: string;
  clock: ManualClock;
  prisma: PrismaClient;
  deps: ServerDeps;
}

type Overrides = Partial<Omit<ServerDeps, "config">> & { config?: Partial<AppConfig> };

/** Starts the real server on a free port with a manual clock, silent logger and the test database. */
export async function startTestServer(overrides: Overrides = {}): Promise<TestServer> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set for the integration tests.");
  const config: AppConfig = {
    nodeEnv: "test",
    port: 0,
    trustProxyHops: 0,
    extraOrigins: [],
    cookieSecure: false,
    testMatchSeconds: null,
    webDistDir: null,
    unlockAllStages: false,
    mail: null,
    databaseUrl,
    ...overrides.config,
  };
  const clock = overrides.clock ?? new ManualClock();
  if (!(clock instanceof ManualClock)) {
    throw new Error("startTestServer: the clock override must be a ManualClock.");
  }
  const prisma = overrides.prisma ?? getTestPrisma();
  const deps: ServerDeps = {
    config,
    prisma,
    clock,
    random: overrides.random ?? systemRandom,
    logger: overrides.logger ?? silentLogger,
    catalog: overrides.catalog ?? createStaticCatalog(config.nodeEnv),
    engine: overrides.engine ?? new FakeEngine(),
    // Never real mail. Null (no sender configured) must stay null.
    mailer: overrides.mailer === undefined ? new MemoryMailer() : overrides.mailer,
  };
  const running = await startServer(deps, { port: config.port });
  const url = `http://127.0.0.1:${running.port}`;
  return {
    ...running,
    url,
    origin: url,
    clock,
    prisma,
    deps,
  };
}
