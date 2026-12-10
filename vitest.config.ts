import { defineConfig } from "vitest/config";

// Unit tests: one Vitest project per workspace package, plus the repo-level lint tests.
// Integration tests (tests/integration) have their own config: vitest.integration.config.ts.
export default defineConfig({
  test: {
    projects: [
      "packages/*",
      "apps/*",
      {
        test: {
          name: "repo",
          include: ["tests/lint/**/*.test.ts"],
        },
      },
    ],
  },
});
