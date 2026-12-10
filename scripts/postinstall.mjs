// Runs after `pnpm install`: generates the Prisma client into apps/server/src/generated/prisma
// (git-ignored). Skips while prisma/schema.prisma does not exist yet.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync("prisma/schema.prisma")) {
  execSync("prisma generate", { stdio: "inherit" });
} else {
  console.log("postinstall: prisma/schema.prisma not found, skipping prisma generate.");
}
