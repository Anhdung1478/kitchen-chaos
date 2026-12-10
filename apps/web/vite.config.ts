import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** The game server in development (pnpm dev starts both). */
const SERVER_URL = "http://localhost:3100";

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
});
