import { RENDER_SETTINGS } from "@kc/game-renderer";
import { WebGLRenderer } from "three";
import type { ChapterId } from "./backdrop";
import { createKitchenStage } from "./kitchen";
import { KITCHEN } from "./kitchen-settings";

declare global {
  interface Window {
    /** Called by build.mjs: draws a chapter's kitchen and gives it as a WebP data URL. */
    drawKitchen?: (chapter: ChapterId) => string;
  }
}

window.drawKitchen = (chapter) => {
  const { width, height, supersample, webpQuality } = KITCHEN;
  const { kit, scene, camera } = createKitchenStage(chapter);
  const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.toneMapping = RENDER_SETTINGS.toneMapping;
  renderer.toneMappingExposure = RENDER_SETTINGS.toneMappingExposure;
  renderer.outputColorSpace = RENDER_SETTINGS.outputColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = RENDER_SETTINGS.shadowMapType;
  renderer.setPixelRatio(1);
  renderer.setSize(width * supersample, height * supersample, false);
  renderer.render(scene, camera);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const paper = canvas.getContext("2d");
  if (paper === null) throw new Error("no 2D canvas");
  paper.imageSmoothingQuality = "high";
  paper.drawImage(renderer.domElement, 0, 0, width, height);
  if (renderer.getContext().isContextLost()) throw new Error("the WebGL context was lost");
  kit.dispose();
  renderer.dispose();
  return canvas.toDataURL("image/webp", webpQuality);
};
