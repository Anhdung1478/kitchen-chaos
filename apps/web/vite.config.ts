import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/** The game server in development (pnpm dev starts both). */
const SERVER_URL = "http://localhost:122";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: SERVER_URL },
      "/socket.io": { target: SERVER_URL, ws: true },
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
});
