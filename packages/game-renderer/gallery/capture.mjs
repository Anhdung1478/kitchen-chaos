// Screenshots of gallery presets: node packages/game-renderer/gallery/capture.mjs <preset...|all>
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const shots = fileURLToPath(new URL("shots/", import.meta.url));
const origin = "http://localhost:5180";
const IGNORED = /GPU stall due to ReadPixels/;

const requested = process.argv.slice(2);
if (requested.length === 0) {
  console.error("usage: capture.mjs <preset...|all>");
  process.exit(1);
}

mkdirSync(shots, { recursive: true });
const server = await createServer({
  configFile: fileURLToPath(new URL("vite.config.ts", import.meta.url)),
});
let browser;
const problems = [];
let code = 0;
try {
  await server.listen();
  browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  const probe = await browser.newPage();
  await probe.goto(`${origin}/gallery/`);
  await probe.waitForFunction(() => globalThis.__galleryReady === true, null, { timeout: 60000 });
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
      const page = await browser.newPage({
        viewport: { width: preset.width, height: preset.height },
      });
      page.on("console", (message) => {
        const type = message.type();
        if ((type === "error" || type === "warning") && !IGNORED.test(message.text())) {
          problems.push(`[${name}] ${type}: ${message.text()}`);
        }
      });
      page.on("pageerror", (error) => problems.push(`[${name}] pageerror: ${error.message}`));
      await page.goto(`${origin}/gallery/${preset.params}`);
      await page.waitForFunction(() => globalThis.__galleryReady === true, null, {
        timeout: 60000,
      });
      await page.addStyleTag({ content: "#panel { display: none !important; }" });
      await page.screenshot({ path: `${shots}${name}.png` });
      await page.close();
      console.log(`wrote gallery/shots/${name}.png (${preset.width}x${preset.height})`);
    }
  }
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    code = 1;
  }
} catch (error) {
  console.error(error);
  code = 1;
} finally {
  await browser?.close();
  await server.close();
}
process.exit(code);
