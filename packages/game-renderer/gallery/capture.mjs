// Screenshots of gallery presets: node packages/game-renderer/gallery/capture.mjs <preset...|all>
// Starts its own dev server on the first free port of 5181..5199, with its own Vite cache, so runs can overlap.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const shots = fileURLToPath(new URL("shots/", import.meta.url));
const configFile = fileURLToPath(new URL("vite.config.ts", import.meta.url));
const FIRST_PORT = 5181;
const LAST_PORT = 5199;
const IGNORED = /GPU stall due to ReadPixels/;
const PROBE_QUERY = "?family=chef&t=0";

const requested = process.argv.slice(2);
if (requested.length === 0) {
  console.error("usage: capture.mjs <preset...|all>");
  process.exit(1);
}

/** The first server that can listen on a port of the range; "address in use" moves on to the next port. */
async function startServer(cacheDir) {
  for (let port = FIRST_PORT; port <= LAST_PORT; port += 1) {
    const server = await createServer({
      configFile,
      cacheDir,
      server: { port, strictPort: true, hmr: false },
    });
    try {
      await server.listen();
      return server;
    } catch (error) {
      await server.close();
      if (!/in use/i.test(String(error?.message ?? error))) throw error;
    }
  }
  throw new Error(`no free port in ${FIRST_PORT}..${LAST_PORT}`);
}

mkdirSync(shots, { recursive: true });
const cacheDir = mkdtempSync(join(tmpdir(), "kc-gallery-"));
let server;
let browser;
const problems = [];
let code = 0;

/** Opens a gallery page, collects its console problems and waits for ready or for the page's own error. */
async function openGallery(label, url, viewport) {
  const page = await browser.newPage({ viewport });
  page.on("console", (message) => {
    const type = message.type();
    if ((type === "error" || type === "warning") && !IGNORED.test(message.text())) {
      problems.push(`[${label}] ${type}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => problems.push(`[${label}] pageerror: ${error.message}`));
  await page.goto(url);
  await page.waitForFunction(
    () => globalThis.__galleryReady === true || globalThis.__galleryError !== undefined,
    null,
    { timeout: 60000 },
  );
  const failure = await page.evaluate(() => globalThis.__galleryError);
  if (failure !== undefined) {
    await page.close();
    throw new Error(`[${label}] gallery error: ${failure}`);
  }
  return page;
}

try {
  server = await startServer(cacheDir);
  const origin = server.resolvedUrls?.local[0];
  if (origin === undefined) throw new Error("the dev server has no URL");
  const gallery = new URL("gallery/", origin).href;
  browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  const probe = await openGallery("probe", `${gallery}${PROBE_QUERY}`, { width: 640, height: 360 });
  const presets = await probe.evaluate(() => globalThis.__galleryPresets);
  await probe.close();

  const wanted = requested.includes("all") ? presets.map((p) => p.name) : requested;
  const unknown = wanted.filter((name) => !presets.some((p) => p.name === name));
  if (unknown.length > 0) {
    console.error(
      `unknown preset(s): ${unknown.join(", ")}\nknown: ${presets.map((p) => p.name).join(", ")}`,
    );
    code = 1;
  } else {
    for (const name of wanted) {
      const preset = presets.find((p) => p.name === name);
      const page = await openGallery(name, `${gallery}${preset.params}`, {
        width: preset.width,
        height: preset.height,
      });
      await page.addStyleTag({ content: "#panel { display: none !important; }" });
      await page.screenshot({ path: `${shots}${name}.png` });
      await page.close();
      console.log(
        `wrote gallery/shots/${name}.png (${preset.width}x${preset.height}) from ${origin}`,
      );
    }
  }
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    code = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  if (problems.length > 0) console.error(problems.join("\n"));
  code = 1;
} finally {
  await browser?.close();
  await server?.close();
  rmSync(cacheDir, { recursive: true, force: true });
}
process.exit(code);
