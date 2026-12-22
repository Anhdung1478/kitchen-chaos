// Draws every picture the app shows (dishes, ingredients, chefs) from the game's own models:
//   pnpm pictures:build
// Writes the sheets and their list to src/assets/pictures and the fingerprints pictures.test.ts
// compares the models and draw.ts with. Run it after a change to a model, a material, the light or
// draw.ts.
/* global window -- in the functions run inside the page */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import * as prettier from "prettier";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const assets = join(root, "src/assets/pictures");
const PREFIX = "data:image/webp;base64,";

const writeJson = async (path, value) =>
  writeFileSync(
    path,
    await prettier.format(JSON.stringify(value), { parser: "json", printWidth: 100 }),
  );

// An own cache folder and port, no hot reload: a running `pnpm dev` notices nothing.
const cacheDir = mkdtempSync(join(tmpdir(), "kc-pictures-"));
const server = await createServer({
  root,
  configFile: false,
  cacheDir,
  logLevel: "warn",
  server: { host: "127.0.0.1", port: 4390, hmr: false, watch: null },
});
let browser;
try {
  await server.listen();
  const { sheetPlans } = await server.ssrLoadModule("/pictures/keys.ts");
  const { fingerprints, fileFingerprint, codeFingerprint } = await server.ssrLoadModule(
    "/pictures/fingerprint.ts",
  );
  const plans = sheetPlans();

  browser = await chromium.launch();
  const page = await browser.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("pictures/index.html", server.resolvedUrls.local[0]).href);
  await page
    .waitForFunction(() => window.drawSheet !== undefined)
    .catch((error) => {
      throw new Error(problems.join("\n") || error.message);
    });

  const files = {};
  for (const plan of plans) {
    const url = await page.evaluate((p) => window.drawSheet(p), plan);
    if (!url.startsWith(PREFIX)) throw new Error("this browser cannot write WebP");
    const bytes = Buffer.from(url.slice(PREFIX.length), "base64");
    writeFileSync(join(assets, `${plan.name}.webp`), bytes);
    files[plan.name] = fileFingerprint(bytes);
    console.log(
      `${plan.name}.webp: ${plan.keys.length} pictures, ${Math.ceil(bytes.length / 1024)} KB`,
    );
  }
  await writeJson(join(assets, "sheets.json"), plans);
  await writeJson(join(root, "pictures/fingerprints.json"), {
    files,
    drawing: codeFingerprint(readFileSync(join(root, "pictures/draw.ts"), "utf8")),
    pictures: fingerprints(plans),
  });
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
