import { execSync } from "node:child_process";
import { resolveTestDatabaseUrl } from "../e2e/support/environment";

/** Applies every migration to kitchen_chaos_test (never truncates), as the main suite does. */
export default function globalSetup(): void {
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: resolveTestDatabaseUrl(),
      PRISMA_HIDE_UPDATE_MESSAGE: "1",
    },
  });
}
