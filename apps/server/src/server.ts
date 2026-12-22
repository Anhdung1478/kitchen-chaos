import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startServer, type RunningServer } from "./bootstrap";
import { loadConfig } from "./config/env";
import { createContentCatalog } from "./content/catalog";
import { createPrismaClient, type PrismaClient } from "./db/prisma";
import { createMailer } from "./mail/mailer";
import { GameCoreEngine } from "./match/gameCoreEngine";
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

/** How long a shutdown waits for result saves and reset mails that are still in flight. */
const SHUTDOWN_WAIT_MS = 5000;

// The entry point, and the only file that reads process.env.
if (import.meta.main) {
  // A startup error is logged as one line with its message only (never a stack or a secret).
  let logger = createConsoleLogger({ includeStack: false });
  let prisma: PrismaClient | undefined;
  let server: RunningServer;
  try {
    loadDotEnv();
    const config = loadConfig(process.env);
    logger = createConsoleLogger({ includeStack: config.nodeEnv !== "production" });
    prisma = createPrismaClient(config.databaseUrl);
    server = await startServer({
      config,
      prisma,
      clock: systemClock,
      random: systemRandom,
      logger,
      catalog: createContentCatalog(config.nodeEnv),
      engine: new GameCoreEngine({ matchSecondsOverride: config.testMatchSeconds }),
      mailer: createMailer(config, logger),
    });
    logger.info("Kitchen Chaos server listening", {
      url: `http://localhost:${server.port}`,
      nodeEnv: config.nodeEnv,
      mail: config.mail?.kind ?? "off",
    });
  } catch (error) {
    // Only the message: it never holds the DATABASE_URL value or another secret.
    logger.error("Kitchen Chaos server failed to start", {
      message: error instanceof Error ? error.message : String(error),
    });
    await prisma?.$disconnect().catch(() => undefined);
    process.exit(1);
  }

  let stopping = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (stopping) process.exit(1);
    stopping = true;
    logger.info("Kitchen Chaos server stopping", { signal });
    void (async () => {
      // Saves and mails in flight finish first: the database must not close under them.
      await Promise.all([
        server.realtime.drainSaves(SHUTDOWN_WAIT_MS),
        server.services.passwordReset.drain(SHUTDOWN_WAIT_MS),
      ]);
      await server.close();
      await prisma?.$disconnect();
    })().then(
      () => {
        logger.info("Kitchen Chaos server stopped");
        process.exit(0);
      },
      (error: unknown) => {
        logger.error("Kitchen Chaos server failed to stop cleanly", {
          message: error instanceof Error ? error.message : String(error),
        });
        process.exit(1);
      },
    );
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
