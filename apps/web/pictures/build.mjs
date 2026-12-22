// Draws every picture the app shows (dishes, ingredients, chefs, the kitchens behind the menus) from
// the game's own models:
//   pnpm pictures:build
// Writes the sheets, their list and the backdrops to src/assets/pictures and the fingerprints
// pictures.test.ts compares the models and the drawing code with. Run it after a change to a model,
// a material, the light, a chapter's last stage or the drawing code.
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
  const { BACKDROP_CHAPTERS } = await server.ssrLoadModule("/pictures/backdrop.ts");
  const { fingerprints, backdropFingerprints, fileFingerprint, codeFingerprint, DRAWING_CODE } =
    await server.ssrLoadModule("/pictures/fingerprint.ts");
  const plans = sheetPlans();

  browser = await chromium.launch();
  const page = await browser.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("pictures/index.html", server.resolvedUrls.local[0]).href);
  await page
    .waitForFunction(() => window.drawBackdrop !== undefined)
    .catch((error) => {
      throw new Error(problems.join("\n") || error.message);
    });

  const files = {};
  const save = (name, url, what) => {
    if (!url.startsWith(PREFIX)) throw new Error("this browser cannot write WebP");
    const bytes = Buffer.from(url.slice(PREFIX.length), "base64");
    writeFileSync(join(assets, `${name}.webp`), bytes);
    files[name] = fileFingerprint(bytes);
    console.log(`${name}.webp: ${what}, ${Math.ceil(bytes.length / 1024)} KB`);
  };
  for (const plan of plans) {
    const url = await page.evaluate((p) => window.drawSheet(p), plan);
    save(plan.name, url, `${plan.keys.length} pictures`);
  }
  for (const chapter of BACKDROP_CHAPTERS) {
    const url = await page.evaluate((c) => window.drawBackdrop(c), chapter);
    save(`backdrop-${chapter}`, url, "the kitchen behind the menus");
  }
  await writeJson(join(assets, "sheets.json"), plans);
  await writeJson(join(root, "pictures/fingerprints.json"), {
    files,
    drawing: codeFingerprint(
      DRAWING_CODE.map((name) => readFileSync(join(root, "pictures", name), "utf8")).join("\n"),
    ),
    pictures: fingerprints(plans),
    backdrops: backdropFingerprints(),
  });
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
