import { createIconStage, createRendererKit, RENDER_SETTINGS } from "@kc/game-renderer";
import { WebGLRenderer, type OrthographicCamera } from "three";
import { createBackdropStage, type ChapterId } from "./backdrop";
import type { SheetPlan } from "./keys";
import { BACKDROP, FOOD_FILL, PICTURE_KIT, STICKER, SUPERSAMPLE, WEBP_QUALITY } from "./settings";

declare global {
  interface Window {
    /** Called by build.mjs: each draws one file and gives it as a WebP data URL. */
    drawSheet?: (plan: SheetPlan) => string;
    drawBackdrop?: (chapter: ChapterId) => string;
  }
}

/** The renderer of the game, on a canvas of its own. */
function createRenderer(width: number, height: number): WebGLRenderer {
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
  renderer.setSize(width, height, false);
  return renderer;
}

function finish(renderer: WebGLRenderer): void {
  if (renderer.getContext().isContextLost()) throw new Error("the WebGL context was lost");
  renderer.dispose();
}

function createPaper(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const paper = canvas.getContext("2d", { willReadFrequently: true });
  if (paper === null) throw new Error("no 2D canvas");
  paper.imageSmoothingQuality = "high";
  return paper;
}

/** The drawn part of a picture: its middle and longest side, as fractions of the picture. */
function measure(paper: CanvasRenderingContext2D): { x: number; y: number; longest: number } {
  const { width: size } = paper.canvas;
  const { data } = paper.getImageData(0, 0, size, size);
  let [left, right, top, bottom] = [size, -1, size, -1];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if ((data[(y * size + x) * 4 + 3] ?? 0) < 128) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) throw new Error("nothing was drawn");
  return {
    x: (left + right + 1) / 2 / size,
    y: (top + bottom + 1) / 2 / size,
    longest: Math.max(right + 1 - left, bottom + 1 - top) / size,
  };
}

/** Moves and zooms the camera so that the measured part lies in the middle and is `fill` long. */
function reframe(
  camera: OrthographicCamera,
  seen: { x: number; y: number; longest: number },
  fill: number,
): void {
  const { left, top } = camera;
  const width = camera.right - left;
  const height = top - camera.bottom;
  const x = left + seen.x * width;
  const y = top - seen.y * height;
  const zoom = seen.longest / fill;
  camera.left = x - (width * zoom) / 2;
  camera.right = x + (width * zoom) / 2;
  camera.top = y + (height * zoom) / 2;
  camera.bottom = y - (height * zoom) / 2;
  camera.updateProjectionMatrix();
}

/** Lays `edge` pixels of eggshell round what is on the paper, under it. */
function addStickerEdge(paper: CanvasRenderingContext2D, edge: number): void {
  const { canvas } = paper;
  const outline = createPaper(canvas.width, canvas.height);
  // Rings close enough together that even a thin whisker leaves no gap between them.
  for (let radius = edge; radius > 0; radius -= 3) {
    const steps = Math.ceil((2 * Math.PI * radius) / 3);
    for (let i = 0; i < steps; i += 1) {
      const angle = (i / steps) * 2 * Math.PI;
      outline.drawImage(
        canvas,
        Math.round(Math.cos(angle) * radius),
        Math.round(Math.sin(angle) * radius),
      );
    }
  }
  outline.globalCompositeOperation = "source-in";
  outline.fillStyle = STICKER.colour;
  outline.fillRect(0, 0, canvas.width, canvas.height);
  paper.globalCompositeOperation = "destination-over";
  paper.drawImage(outline.canvas, 0, 0);
  paper.globalCompositeOperation = "source-over";
}

window.drawSheet = ({ name, cell, columns, keys }) => {
  const size = cell * SUPERSAMPLE;
  const renderer = createRenderer(size, size);
  const kit = createRendererKit({ quality: PICTURE_KIT });
  // The angle and light of the game. No background: the pictures lie on whatever the UI has there.
  const stage = createIconStage(kit);
  stage.scene.background = null;

  const sheet = createPaper(columns * cell, Math.ceil(keys.length / columns) * cell);
  const picture = createPaper(size, size);
  const draw = (): void => {
    renderer.render(stage.scene, stage.camera);
    picture.clearRect(0, 0, size, size);
    picture.drawImage(renderer.domElement, 0, 0);
  };
  keys.forEach((key, i) => {
    stage.frame(kit.registry.createSync(key));
    draw();
    if (name === "food") {
      reframe(stage.camera, measure(picture), FOOD_FILL - 2 * STICKER.width);
      draw();
      addStickerEdge(picture, STICKER.width * size);
    }
    const x = (i % columns) * cell;
    sheet.drawImage(picture.canvas, x, Math.floor(i / columns) * cell, cell, cell);
  });
  kit.dispose();
  finish(renderer);
  return sheet.canvas.toDataURL("image/webp", WEBP_QUALITY);
};

window.drawBackdrop = (chapter) => {
  const { width, height, bleed, blur, saturation, webpQuality } = BACKDROP;
  const [fullWidth, fullHeight] = [width + 2 * bleed, height + 2 * bleed];
  const { kit, scene, camera } = createBackdropStage(chapter);
  const renderer = createRenderer(fullWidth * 2, fullHeight * 2);
  renderer.render(scene, camera);
  const sharp = createPaper(fullWidth, fullHeight);
  sharp.drawImage(renderer.domElement, 0, 0, fullWidth, fullHeight);
  kit.dispose();
  finish(renderer);

  const paper = createPaper(width, height);
  paper.filter = `blur(${blur}px) saturate(${saturation})`;
  paper.drawImage(sharp.canvas, -bleed, -bleed);
  return paper.canvas.toDataURL("image/webp", webpQuality);
};
