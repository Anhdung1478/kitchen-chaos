import { RENDER_SETTINGS } from "@kc/game-renderer";
import { WebGLRenderer } from "three";
import { TITLE } from "./title-settings";
import { createTitleStage } from "./title";

declare global {
  interface Window {
    /** Called by build.mjs: draws the title picture and gives it as a WebP data URL. */
    drawTitle?: () => string;
  }
}

window.drawTitle = () => {
  const { width, height, supersample, webpQuality } = TITLE;
  const { kit, scene, camera } = createTitleStage();
  const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.toneMapping = RENDER_SETTINGS.toneMapping;
  renderer.toneMappingExposure = RENDER_SETTINGS.toneMappingExposure;
  renderer.outputColorSpace = RENDER_SETTINGS.outputColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = RENDER_SETTINGS.shadowMapType;
  renderer.setPixelRatio(1);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const paper = canvas.getContext("2d");
  if (paper === null) throw new Error("no 2D canvas");
  paper.imageSmoothingQuality = "high";
  // In four parts: the whole of it at once is more than some machines can draw.
  const [w, h] = [width / 2, height / 2];
  renderer.setSize(w * supersample, h * supersample, false);
  for (const x of [0, w]) {
    for (const y of [0, h]) {
      camera.setViewOffset(width, height, x, y, w, h);
      renderer.render(scene, camera);
      paper.drawImage(renderer.domElement, x, y, w, h);
    }
  }
  if (renderer.getContext().isContextLost()) throw new Error("the WebGL context was lost");
  kit.dispose();
  renderer.dispose();
  return canvas.toDataURL("image/webp", webpQuality);
};
