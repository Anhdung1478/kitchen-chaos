import { Box3, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";
import { createRendererKit } from "../kit";
import { fitGameCamera, pixelsPerTile } from "../scene/camera";
import { createLightingRig } from "../scene/lighting";
import { QUALITY_PRESETS, RENDER_SETTINGS } from "../scene/quality";
import { hasTimeParam, parseGalleryParams } from "./params";
import { buildPanel } from "./panel";
import { pickView } from "./pick-view";
import { GRID_SPACING } from "./views/grid.view";

interface PlacedLabel {
  el: HTMLElement;
  world: Vector3;
}

declare global {
  interface Window {
    __galleryReady?: boolean;
    __galleryPresets?: unknown;
    __galleryError?: string;
  }
}

async function main(): Promise<void> {
  // Imported here, not at the top: a malformed view file throws while the list is built, and the page must report it.
  const { GALLERY_VIEWS } = await import("./views/index");
  const params = parseGalleryParams(location.search);
  const frozen = hasTimeParam(location.search);
  const view = pickView(GALLERY_VIEWS, params.view);
  const settings = QUALITY_PRESETS[params.quality];

  const width = Math.max(window.innerWidth, 1);
  const height = Math.max(window.innerHeight, 1);
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.toneMapping = RENDER_SETTINGS.toneMapping;
  renderer.toneMappingExposure = RENDER_SETTINGS.toneMappingExposure;
  renderer.outputColorSpace = RENDER_SETTINGS.outputColorSpace;
  renderer.shadowMap.enabled = settings.shadows;
  renderer.shadowMap.type = RENDER_SETTINGS.shadowMapType;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, settings.maxPixelRatio));
  renderer.setSize(width, height);
  document.body.prepend(renderer.domElement);

  const kit = createRendererKit({ quality: params.quality });
  const scene = new Scene();
  const rig = createLightingRig(kit, params.theme);
  scene.add(rig.root);
  scene.background = rig.background;
  scene.fog = rig.fog;

  const aspect = width / height;
  const camera = new OrthographicCamera(-aspect, aspect, 1, -1, 0.1, 200);
  const labelHost = document.getElementById("labels");
  const labels: PlacedLabel[] = [];
  const bounds: Box3 = await view.build({
    kit,
    scene,
    camera,
    params,
    addLabel(text, world, options) {
      const el = document.createElement("div");
      el.className = options?.blockout === true ? "label blockout" : "label";
      el.textContent = text.replace(/:/g, ":​");
      labelHost?.append(el);
      labels.push({ el, world: world.clone() });
    },
  });

  if (params.px === null) {
    fitGameCamera(camera, bounds, { width, height });
  } else {
    // No HUD bands: the content is centred, and the zoom gives the requested on-screen size.
    fitGameCamera(camera, bounds, { width, height }, { hudTop: 0, hudBottom: 0 });
    camera.zoom = (params.px * (camera.top - camera.bottom)) / height;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }
  rig.fitShadow(bounds);

  // A label is as wide as its cell, so neighbours never overlap; small cells get a smaller font.
  const cellPx = pixelsPerTile(camera, height) * GRID_SPACING;
  for (const { el } of labels) {
    el.style.maxWidth = `${Math.max(cellPx - 4, 40)}px`;
    if (cellPx < 90) el.style.fontSize = "9px";
  }

  const projected = new Vector3();
  const placeLabels = (): void => {
    for (const { el, world } of labels) {
      projected.copy(world).project(camera);
      el.style.left = `${((projected.x + 1) / 2) * width}px`;
      el.style.top = `${((1 - projected.y) / 2) * height}px`;
    }
  };

  const panel = document.getElementById("panel");
  if (panel) {
    const shown = Math.round(pixelsPerTile(camera, height) * 10) / 10;
    const note =
      (view.name !== params.view ? `unknown view "${params.view}": showing ${view.name}. ` : "") +
      `${shown} px/tile. No ambient occlusion here: contact shadows in the game's high quality are slightly deeper.`;
    buildPanel(panel, params, GALLERY_VIEWS, frozen, note);
  }

  if (frozen) {
    const steps = Math.round(params.t * 60);
    for (let i = 0; i < steps; i += 1) kit.update(1 / 60, camera);
    placeLabels();
    renderer.render(scene, camera);
  } else {
    let last = performance.now();
    const frame = (now: number): void => {
      kit.update(Math.min((now - last) / 1000, 0.1), camera);
      last = now;
      placeLabels();
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
    };
    placeLabels();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  window.__galleryPresets = GALLERY_VIEWS.flatMap((v) => v.presets);
  window.__galleryReady = true;

  let timer: number | undefined;
  window.addEventListener("resize", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => location.reload(), 300);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  window.__galleryError = error instanceof Error ? error.message : String(error);
});
