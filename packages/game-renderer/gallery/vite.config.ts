import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Dev server for the model gallery only: http://localhost:5180/gallery/
export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  server: { port: 5180, strictPort: true },
});
