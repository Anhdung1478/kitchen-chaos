// Draws every picture the app shows (dishes, ingredients, chefs, the kitchens behind the menus, the
// title picture, the kitchens in the lobby) from the game's own models:
//   pnpm pictures:build            all of them
//   pnpm pictures:build title      the title picture alone; the others and their fingerprints stay
//   pnpm pictures:build kitchens   the same for the six kitchens in the lobby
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
const PARTS = ["sheets", "title", "kitchens"];
const only = process.argv[2];
if (only !== undefined && !PARTS.includes(only)) {
  throw new Error(`"${only}" is no part of the pictures: ${PARTS.join(", ")}`);
}
const drawn = (part) => only === undefined || only === part;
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
  const {
    fingerprints,
    backdropFingerprints,
    titleFingerprint,
    kitchenFingerprints,
    fileFingerprint,
    codeFingerprint,
    DRAWING_CODE,
    TITLE_DRAWING_CODE,
    KITCHEN_DRAWING_CODE,
  } = await server.ssrLoadModule("/pictures/fingerprint.ts");
  const plans = sheetPlans();

  browser = await chromium.launch();
  const page = await browser.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("pictures/index.html", server.resolvedUrls.local[0]).href);
  await page
    .waitForFunction(() => window.drawBackdrop && window.drawTitle && window.drawKitchen)
    .catch((error) => {
      throw new Error(problems.join("\n") || error.message);
    });

  const list = join(root, "pictures/fingerprints.json");
  const marks = JSON.parse(readFileSync(list, "utf8"));
  // Nothing is left of a picture that is no longer drawn.
  if (only === undefined) marks.files = {};
  const codeMark = (names) =>
    codeFingerprint(names.map((n) => readFileSync(join(root, "pictures", n), "utf8")).join("\n"));
  const save = (name, url, what) => {
    if (!url.startsWith(PREFIX)) throw new Error("this browser cannot write WebP");
    const bytes = Buffer.from(url.slice(PREFIX.length), "base64");
    writeFileSync(join(assets, `${name}.webp`), bytes);
    marks.files[name] = fileFingerprint(bytes);
    console.log(`${name}.webp: ${what}, ${Math.ceil(bytes.length / 1024)} KB`);
  };
  if (drawn("sheets")) {
    for (const plan of plans) {
      const url = await page.evaluate((p) => window.drawSheet(p), plan);
      save(plan.name, url, `${plan.keys.length} pictures`);
    }
    for (const chapter of BACKDROP_CHAPTERS) {
      const url = await page.evaluate((c) => window.drawBackdrop(c), chapter);
      save(`backdrop-${chapter}`, url, "the kitchen behind the menus");
    }
    await writeJson(join(assets, "sheets.json"), plans);
    marks.drawing = codeMark(DRAWING_CODE);
    marks.pictures = fingerprints(plans);
    marks.backdrops = backdropFingerprints();
  }
  if (drawn("title")) {
    save("title", await page.evaluate(() => window.drawTitle()), "the title picture");
    marks.title = { drawing: codeMark(TITLE_DRAWING_CODE), scene: titleFingerprint() };
  }
  if (drawn("kitchens")) {
    for (const chapter of BACKDROP_CHAPTERS) {
      const url = await page.evaluate((c) => window.drawKitchen(c), chapter);
      save(`kitchen-${chapter}`, url, "the kitchen in the lobby");
    }
    marks.kitchens = { drawing: codeMark(KITCHEN_DRAWING_CODE), scenes: kitchenFingerprints() };
  }
  await writeJson(list, marks);
} finally {
  await browser?.close();
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
