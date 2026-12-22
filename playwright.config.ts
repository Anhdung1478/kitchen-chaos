import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import {
  E2E_BASE_URL,
  E2E_CONTROL_PORT,
  E2E_SERVER_PORT,
  E2E_WEB_PORT,
  E2E_MATCH_SECONDS,
  resolveTestDatabaseUrl,
} from "./tests/e2e/support/environment";

// End-to-end tests: the real server (kitchen_chaos_test only) and `vite --mode test` (which turns
// on window.__kcDebug), on their own ports. Playwright refuses to start if either port is already
// taken, and stops both servers when the run ends. Run with `pnpm e2e`. Do not run it at the same
// time as `pnpm test:integration`: that suite empties the tables the e2e accounts live in.

const databaseUrl = resolveTestDatabaseUrl();

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Software WebGL, as the renderer gallery uses: the game screen renders headless.
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
      },
    },
  ],
  webServer: [
    {
      name: "server",
      // The game server (tsx src/server.ts, from apps/server) under a small supervisor that the
      // persistence spec asks to restart it (tests/e2e/support/gameServerSupervisor.ts).
      command: "pnpm exec tsx ../../tests/e2e/support/gameServerSupervisor.ts",
      cwd: "apps/server",
      port: E2E_SERVER_PORT,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: "test",
        PORT: String(E2E_SERVER_PORT),
        DATABASE_URL: databaseUrl,
        // Each test browser context sends its own X-Forwarded-For, so the per-address limits
        // (5 registrations an hour) apply per simulated player instead of to the whole run.
        TRUST_PROXY: "1",
        KC_TEST_MATCH_SECONDS: String(E2E_MATCH_SECONDS),
        // The specs choose any kitchen directly; unlocking is covered by the integration tests.
        UNLOCK_ALL_STAGES: "true",
        // Read by the supervisor only (it does not pass them on to the game server). Its events go
        // to a file in test-results/, the output folder's parent; the supervisor empties it on start.
        KC_E2E_CONTROL_PORT: String(E2E_CONTROL_PORT),
        KC_E2E_SUPERVISOR_LOG: resolve("test-results/e2e-supervisor.log"),
      },
    },
    {
      name: "web",
      command: `pnpm exec vite --mode test --port ${E2E_WEB_PORT} --strictPort`,
      cwd: "apps/web",
      port: E2E_WEB_PORT,
      reuseExistingServer: false,
      timeout: 60_000,
      // vite.config.ts points its /api and /socket.io proxy at this PORT.
      env: { PORT: String(E2E_SERVER_PORT) },
    },
  ],
});
