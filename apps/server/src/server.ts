import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startServer } from "./bootstrap";
import { loadConfig } from "./config/env";
import { createStaticCatalog } from "./content/catalog";
import { createPrismaClient } from "./db/prisma";
import { FakeEngine } from "./match/fakeEngine";
import { systemClock } from "./time/clock";
import { createConsoleLogger } from "./util/logger";
import { systemRandom } from "./util/random";

/** Loads the repository's .env file if it exists. Real environment variables win. */
function loadDotEnv(): void {
  const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

// The entry point, and the only file that reads process.env.
if (import.meta.main) {
  loadDotEnv();
  const config = loadConfig(process.env);
  const prisma = createPrismaClient(config.databaseUrl);
  const logger = createConsoleLogger({ includeStack: config.nodeEnv !== "production" });
  const server = await startServer({
    config,
    prisma,
    clock: systemClock,
    random: systemRandom,
    logger,
    catalog: createStaticCatalog(config.nodeEnv),
    engine: new FakeEngine(), // the real simulation replaces it in Task 20
  });
  logger.warn("Matches use a stand-in simulation (FakeEngine) until the real engine is wired in");
  logger.info("Kitchen Chaos server listening", {
    url: `http://localhost:${server.port}`,
    nodeEnv: config.nodeEnv,
  });

  let stopping = false;
  const shutdown = (): void => {
    if (stopping) return;
    stopping = true;
    void server
      .close()
      .then(() => prisma.$disconnect())
      .then(
        () => process.exit(0),
        () => process.exit(1),
      );
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
