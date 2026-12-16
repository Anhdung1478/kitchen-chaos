import { execSync } from "node:child_process";
import { resolveTestDatabaseUrl } from "./support/environment";

/** Applies every migration to kitchen_chaos_test, as the integration suite does. Never truncates. */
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
