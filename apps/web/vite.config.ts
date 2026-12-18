import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const REPOSITORY_ROOT = fileURLToPath(new URL("../..", import.meta.url));

/**
 * PORT from the environment, else from the root .env files (the same files and order as Vite's
 * `loadEnv`). Not `loadEnv` itself: it also copies the root .env's NODE_ENV=development into
 * VITE_USER_NODE_ENV, which turns `vite build` into a development build.
 */
function readPort(mode: string): string | undefined {
  if (process.env.PORT !== undefined) return process.env.PORT;
  let port: string | undefined;
  for (const name of [".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`]) {
    const file = join(REPOSITORY_ROOT, name);
    if (!existsSync(file)) continue;
    port = parseEnv(readFileSync(file, "utf8")).PORT ?? port;
  }
  return port;
}

export default defineConfig(({ mode }) => {
  // The server reads the same PORT from the root .env, so the proxy cannot drift from it.
  const envPort = readPort(mode);
  /** The game server in development (pnpm dev starts both). */
  const port = envPort !== undefined && /^\d+$/.test(envPort) ? envPort : "122";
  const serverUrl = `http://localhost:${port}`;
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": { target: serverUrl },
        "/socket.io": { target: serverUrl, ws: true },
      },
    },
    build: {
      // three.js alone is about 1 MB minified; the game is one page, so one chunk is fine for now.
      chunkSizeWarningLimit: 2000,
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      css: { include: [/tokens\.css/], modules: { classNameStrategy: "non-scoped" } },
      restoreMocks: true,
    },
  };
});
