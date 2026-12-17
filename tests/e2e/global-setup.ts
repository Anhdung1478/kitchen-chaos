import { execSync } from "node:child_process";
import { E2E_BASE_URL, resolveTestDatabaseUrl } from "./support/environment";
import { warmViteDependencies } from "./support/viteWarmup";

/**
 * Applies every migration to kitchen_chaos_test, as the integration suite does (never truncates),
 * then warms the web server's dependency pre-bundling (support/viteWarmup.ts). Playwright starts
 * the web servers before this runs.
 */
export default async function globalSetup(): Promise<void> {
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: resolveTestDatabaseUrl(),
      PRISMA_HIDE_UPDATE_MESSAGE: "1",
    },
  });
  await warmViteDependencies(E2E_BASE_URL);
}
