import { execSync } from "node:child_process";
import type { TestProject } from "vitest/node";

/** Applies every migration to the test database before the integration tests run. */
export function setup(project: TestProject): void {
  const databaseUrl = project.config.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set for the integration tests.");
  }
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}
