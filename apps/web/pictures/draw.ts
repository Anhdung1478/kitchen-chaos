import { createIconStage, createRendererKit, RENDER_SETTINGS } from "@kc/game-renderer";
import { WebGLRenderer } from "three";
import type { SheetPlan } from "./keys";
import { PICTURE_KIT, SUPERSAMPLE, WEBP_QUALITY } from "./settings";

declare global {
  interface Window {
    /** Called by build.mjs: draws one sheet and gives it as a WebP data URL. */
    drawSheet?: (plan: SheetPlan) => string;
  }
}

window.drawSheet = ({ cell, columns, keys }) => {
  const renderer = new WebGLRenderer({
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  renderer.toneMapping = RENDER_SETTINGS.toneMapping;
  renderer.toneMappingExposure = RENDER_SETTINGS.toneMappingExposure;
  renderer.outputColorSpace = RENDER_SETTINGS.outputColorSpace;
  renderer.setPixelRatio(1);
  renderer.setClearColor(0, 0);
  renderer.setSize(cell * SUPERSAMPLE, cell * SUPERSAMPLE, false);
  const kit = createRendererKit({ quality: PICTURE_KIT });
  // The angle and light of the game. No background: the pictures lie on whatever the UI has there.
  const stage = createIconStage(kit);
  stage.scene.background = null;

  const sheet = document.createElement("canvas");
  sheet.width = columns * cell;
  sheet.height = Math.ceil(keys.length / columns) * cell;
  const paper = sheet.getContext("2d");
  if (paper === null) throw new Error("no 2D canvas");
  paper.imageSmoothingQuality = "high";
  keys.forEach((key, i) => {
    stage.frame(kit.registry.createSync(key));
    renderer.render(stage.scene, stage.camera);
    const x = (i % columns) * cell;
    paper.drawImage(renderer.domElement, x, Math.floor(i / columns) * cell, cell, cell);
  });
  if (renderer.getContext().isContextLost()) throw new Error("the WebGL context was lost");
  kit.dispose();
  renderer.dispose();
  return sheet.toDataURL("image/webp", WEBP_QUALITY);
};
