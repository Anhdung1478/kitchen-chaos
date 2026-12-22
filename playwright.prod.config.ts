import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import {
  E2E_PROD_BASE_URL,
  E2E_PROD_PORT,
  resolveTestDatabaseUrl,
} from "./tests/e2e/support/environment";

// The production-mode smoke suite (`pnpm e2e:prod`): the web app built as a production bundle and
// served, with the API and the Socket.IO server, by the real server entry with NODE_ENV=production
// on one port, as in the container (docs/deployment.md, "Without Docker"). It checks what the main
// suite, which runs on Vite in test mode, never sees: the security headers and content security
// policy, the Secure session cookie, the static web handler and the real Rollup bundle. The
// database is kitchen_chaos_test only. Playwright refuses to start if the port is taken, and stops
// the server when the run ends. Do not run it at the same time as `pnpm test:integration` or
// `pnpm e2e`: they use the same test database.

const databaseUrl = resolveTestDatabaseUrl();
/** The bundle goes here, never to apps/web/dist; test-results/ is git-ignored. */
const webDist = resolve("test-results/e2e-prod-web");

export default defineConfig({
  testDir: "tests/e2e-prod",
  outputDir: "test-results/e2e-prod",
  globalSetup: "./tests/e2e-prod/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: E2E_PROD_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Software WebGL, as in the main suite: the game screen renders headless.
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
      },
    },
  ],
  webServer: [
    {
      name: "prod",
      // Build (NODE_ENV=production gives a production bundle; check-web-bundle.mjs confirms it),
      // then the server entry from apps/server, as docs/deployment.md does without Docker.
      command: [
        `pnpm --filter @kc/web exec vite build --outDir "${webDist}" --emptyOutDir`,
        `node scripts/check-web-bundle.mjs "${webDist}"`,
        "cd apps/server",
        "node --import tsx src/server.ts",
      ].join(" && "),
      port: E2E_PROD_PORT,
      reuseExistingServer: false,
      // The build takes most of it.
      timeout: 240_000,
      stdout: "ignore",
      stderr: "pipe",
      // POSIX only: Playwright kills the process tree on Windows.
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
      env: {
        NODE_ENV: "production",
        PORT: String(E2E_PROD_PORT),
        DATABASE_URL: databaseUrl,
        WEB_DIST_DIR: webDist,
        // One address for every simulated player: the per-address limits apply to the whole run.
        TRUST_PROXY: "0",
        // As in the main suite: no spec has to win its way to a kitchen.
        UNLOCK_ALL_STAGES: "true",
      },
    },
  ],
});
