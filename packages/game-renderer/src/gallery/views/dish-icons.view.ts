import { Box3, Vector3, WebGLRenderer } from "three";
import { dishFamilies } from "../../dishes/table";
import { createRendererKit } from "../../kit";
import { createIconStage } from "../../scene/icon-stage";
import { RENDER_SETTINGS } from "../../scene/quality";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

const VIEW = "dish-icons";
/** The game renders a dish icon once at this size and shows it at 56 CSS pixels on an order card (the web's ModelIcon). */
const RENDER_PX = 128;
const CARD_PX = 56;

/** Every dish drawn the way the game draws its icons: the icon stage, low quality, no antialiasing, no background. */
async function pictures(): Promise<Map<string, string>> {
  const canvas = document.createElement("canvas");
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  renderer.toneMapping = RENDER_SETTINGS.toneMapping;
  renderer.toneMappingExposure = RENDER_SETTINGS.toneMappingExposure;
  renderer.outputColorSpace = RENDER_SETTINGS.outputColorSpace;
  renderer.setPixelRatio(1);
  renderer.setClearColor(0, 0);
  renderer.setSize(RENDER_PX, RENDER_PX, false);
  const kit = createRendererKit({ quality: "low" });
  const stage = createIconStage(kit);
  stage.scene.background = null;
  const out = new Map<string, string>();
  for (const { dishes } of dishFamilies()) {
    for (const id of dishes) {
      stage.frame(await kit.registry.create(`dish:${id}`));
      renderer.render(stage.scene, stage.camera);
      out.set(id, canvas.toDataURL("image/png"));
    }
  }
  kit.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

/** An HTML sheet over the canvas: one row per family, each icon in the round of an order card with its id below. */
async function build(ctx: GalleryContext): Promise<Box3> {
  const size = ctx.params.px ?? CARD_PX;
  const icons = await pictures();
  const sheet = document.createElement("div");
  // The order card's colours (tokens.css: cream 50, and the ink mixed into cream 200 behind the icon).
  sheet.style.cssText =
    "position:fixed;inset:0;padding:10px;background:rgb(255 246 229);display:flex;flex-direction:column;gap:8px";
  for (const { dishes } of dishFamilies()) {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px";
    for (const id of dishes) {
      const cell = document.createElement("div");
      const width = Math.max(size + 4, 84);
      cell.style.cssText = `width:${width}px;display:grid;justify-items:center;font-size:9px;text-align:center`;
      const image = document.createElement("img");
      image.src = icons.get(id) ?? "";
      image.style.cssText = `width:${size}px;height:${size}px;padding:2px;border-radius:50%;background:rgb(220 198 165)`;
      await image.decode();
      cell.append(image, id);
      row.append(cell);
    }
    sheet.append(row);
  }
  document.body.prepend(sheet);
  document.querySelector("body > canvas")?.remove();
  return new Box3(new Vector3(-1, 0, -1), new Vector3(1, 1, 1));
}

/** px is the size an icon is shown at. */
export const view: GalleryView = {
  name: VIEW,
  presets: [
    preset(VIEW, "dish-icons", {}, { width: 756, height: 520 }),
    preset(VIEW, "dish-icons-large", { px: 128 }, { width: 1140, height: 960 }),
  ],
  build,
};
