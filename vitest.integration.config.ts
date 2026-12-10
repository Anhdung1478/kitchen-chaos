import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Integration tests run against the kitchen_chaos_test database (TEST_DATABASE_URL).
// tests/integration/global-setup.ts applies the migrations to it before any test runs.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos_test";

export default defineConfig({
  test: {
    name: "integration",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testDatabaseUrl,
    },
  },
});
