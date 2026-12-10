import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const REPOSITORY_ROOT = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig(({ mode }) => {
  // The server reads the same PORT from the root .env, so the proxy cannot drift from it.
  const env = loadEnv(mode, REPOSITORY_ROOT, "");
  /** The game server in development (pnpm dev starts both). */
  const port = /^\d+$/.test(env.PORT ?? "") ? env.PORT : "122";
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
