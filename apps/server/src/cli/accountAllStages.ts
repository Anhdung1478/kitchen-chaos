import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "../config/env";
import { createPrismaClient } from "../db/prisma";
import { databaseKind, setAllStages } from "./allStages";

// `pnpm account:all-stages <e-mail> on|off`: the local command for one account's flag.

/** Loads the repository's .env file if it exists. Real environment variables win. */
function loadDotEnv(): void {
  const envFile = fileURLToPath(new URL("../../../../.env", import.meta.url));
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

loadDotEnv();
const databaseUrl = parseEnv(process.env).DATABASE_URL;
process.stdout.write(`database: ${databaseKind(databaseUrl)}\n`);
const prisma = createPrismaClient(databaseUrl);
try {
  const { exitCode, message } = await setAllStages(prisma, process.argv.slice(2));
  process.stdout.write(`${message}\n`);
  process.exitCode = exitCode;
} catch (error) {
  // Only the class: a database error's message can hold the query's arguments.
  const kind = error instanceof Error ? error.constructor.name : typeof error;
  process.stderr.write(`the account could not be changed (${kind})\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
