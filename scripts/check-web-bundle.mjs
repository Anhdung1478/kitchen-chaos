// Fails unless a built web app is a production bundle: `node scripts/check-web-bundle.mjs [dist]`
// (default apps/web/dist). A development build of React carries the "Download the React DevTools"
// banner and calls jsxDEV for every element; a production build has neither.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const DEVELOPMENT_MARKERS = ["Download the React DevTools", "jsxDEV"];

const dist = resolve(process.argv[2] ?? "apps/web/dist");
const assets = join(dist, "assets");
const fail = (message) => {
  console.error(`check-web-bundle: ${message}`);
  process.exit(1);
};

if (!existsSync(join(dist, "index.html"))) fail(`no index.html in ${dist}`);
const scripts = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith(".js")) : [];
if (scripts.length === 0) fail(`no JavaScript files in ${assets}`);

for (const file of scripts) {
  const text = readFileSync(join(assets, file), "utf8");
  const marker = DEVELOPMENT_MARKERS.find((m) => text.includes(m));
  if (marker !== undefined) fail(`${file} is a development build (it contains "${marker}")`);
}
console.log(`check-web-bundle: production bundle (${scripts.length} scripts in ${dist})`);
