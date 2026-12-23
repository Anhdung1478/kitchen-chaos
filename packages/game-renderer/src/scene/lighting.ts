import { Box3, Color, DirectionalLight, Fog, Group, HemisphereLight, Vector3 } from "three";
import { LIGHTING as BUSY_STREET } from "../environments/busy-street/lighting";
import { LIGHTING as SKY_BALLOONS } from "../environments/sky-balloons/lighting";
import { LIGHTING as VOLCANO_RIM } from "../environments/volcano-rim/lighting";
import type { LevelTheme } from "../keys";
import type { RendererKit } from "../kit";
import { LIGHTING_COLORS, THEMES } from "../style/palette";
import type { Vec3 } from "../types";
import { QUALITY_PRESETS } from "./quality";

export interface LightingPreset {
  readonly keyColor: number;
  readonly keyIntensity: number;
  readonly keyDirection: Vec3;
  readonly skyColor: number;
  readonly groundColor: number;
  readonly fillIntensity: number;
  readonly fog: { readonly color: number; readonly near: number; readonly far: number } | null;
}

const TEST_PRESET: LightingPreset = {
  keyColor: LIGHTING_COLORS["test-kitchen"].key,
  keyIntensity: 2.4,
  keyDirection: [-0.3, 1, 0.5],
  skyColor: LIGHTING_COLORS["test-kitchen"].sky,
  groundColor: LIGHTING_COLORS["test-kitchen"].ground,
  fillIntensity: 1.2,
  fog: null,
};

export const LIGHTING_PRESETS: Readonly<Record<LevelTheme, LightingPreset>> = Object.freeze({
  "starter-kitchen": {
    keyColor: LIGHTING_COLORS["starter-kitchen"].key,
    keyIntensity: 2.4,
    keyDirection: [-0.6, 1, 0.5],
    skyColor: LIGHTING_COLORS["starter-kitchen"].sky,
    groundColor: LIGHTING_COLORS["starter-kitchen"].ground,
    fillIntensity: 1.0,
    fog: null,
  },
  "night-market": {
    keyColor: LIGHTING_COLORS["night-market"].key,
    keyIntensity: 2.3,
    keyDirection: [0.2, 1, 0.35],
    skyColor: LIGHTING_COLORS["night-market"].sky,
    groundColor: LIGHTING_COLORS["night-market"].ground,
    fillIntensity: 1.2,
    fog: { color: LIGHTING_COLORS["night-market"].fog ?? 0, near: 46, far: 90 },
  },
  "floating-restaurant": {
    keyColor: LIGHTING_COLORS["floating-restaurant"].key,
    keyIntensity: 2.9,
    keyDirection: [0.8, 0.55, 0.35],
    skyColor: LIGHTING_COLORS["floating-restaurant"].sky,
    groundColor: LIGHTING_COLORS["floating-restaurant"].ground,
    fillIntensity: 1.0,
    fog: { color: LIGHTING_COLORS["floating-restaurant"].fog ?? 0, near: 45, far: 110 },
  },
  "busy-street": BUSY_STREET,
  "sky-balloons": SKY_BALLOONS,
  "volcano-rim": VOLCANO_RIM,
  "test-kitchen": TEST_PRESET,
});

export interface LightingRig {
  readonly root: Group;
  readonly key: DirectionalLight;
  readonly fill: HemisphereLight;
  readonly background: Color;
  readonly fog: Fog | null;
  fitShadow(bounds: Box3): void;
  dispose(): void;
}

const KEY_DISTANCE = 30;
const SHADOW_GROW = 1.5;

/**
 * Follows the kit quality: shadows, map size and radius.
 * `options.shadows: false` keeps shadows off whatever the quality (used by the icon stage).
 */
export function createLightingRig(
  kit: RendererKit,
  theme: LevelTheme,
  options?: { readonly shadows?: boolean },
): LightingRig {
  const preset = LIGHTING_PRESETS[theme];
  const shadowsAllowed = options?.shadows ?? true;
  const direction = new Vector3(...preset.keyDirection).normalize();

  const root = new Group();
  const key = new DirectionalLight(preset.keyColor, preset.keyIntensity);
  key.position.copy(direction).multiplyScalar(KEY_DISTANCE);
  root.add(key, key.target);
  const fill = new HemisphereLight(preset.skyColor, preset.groundColor, preset.fillIntensity);
  root.add(fill);
  const fog = preset.fog ? new Fog(preset.fog.color, preset.fog.near, preset.fog.far) : null;

  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;

  const releaseSize = (): void => {
    key.shadow.map?.dispose();
    key.shadow.map = null;
  };

  const apply = (): void => {
    const settings = QUALITY_PRESETS[kit.quality];
    const on = shadowsAllowed && settings.shadows;
    key.castShadow = on;
    if (!on) {
      releaseSize();
      return;
    }
    const size = settings.shadowMapSize;
    if (key.shadow.mapSize.x !== size || key.shadow.mapSize.y !== size) {
      key.shadow.mapSize.set(size, size);
      releaseSize();
    }
    key.shadow.radius = settings.shadowRadius;
  };

  let disposed = false;
  let unsubscribe: () => void = () => undefined;
  let untrack: () => void = () => undefined;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    untrack();
    key.shadow.map?.dispose();
    key.shadow.map = null;
    key.dispose();
    root.remove(key, key.target, fill);
  };

  // own() throws once the kit is disposed, before anything is subscribed.
  untrack = kit.own({ dispose });
  apply();
  unsubscribe = kit.onQualityChange(apply);

  const fitShadow = (bounds: Box3): void => {
    if (bounds.isEmpty()) return;
    bounds.getCenter(key.target.position);
    key.position.copy(key.target.position).addScaledVector(direction, KEY_DISTANCE);
    root.updateMatrixWorld(true);
    const shadow = key.shadow;
    shadow.updateMatrices(key);
    const camera = shadow.camera;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minDepth = Infinity;
    let maxDepth = -Infinity;
    const corner = new Vector3();
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          corner.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
          minX = Math.min(minX, corner.x);
          maxX = Math.max(maxX, corner.x);
          minY = Math.min(minY, corner.y);
          maxY = Math.max(maxY, corner.y);
          minDepth = Math.min(minDepth, -corner.z);
          maxDepth = Math.max(maxDepth, -corner.z);
        }
      }
    }
    camera.left = minX - SHADOW_GROW;
    camera.right = maxX + SHADOW_GROW;
    camera.bottom = minY - SHADOW_GROW;
    camera.top = maxY + SHADOW_GROW;
    camera.near = Math.max(0.1, minDepth - SHADOW_GROW);
    camera.far = maxDepth + SHADOW_GROW;
    camera.updateProjectionMatrix();
  };

  return {
    root,
    key,
    fill,
    background: new Color(THEMES[theme].background),
    fog,
    fitShadow,
    dispose,
  };
}
