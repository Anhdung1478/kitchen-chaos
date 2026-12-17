import { QUALITY_PRESETS, type QualityLevel } from "@kc/game-renderer";
import type { Material, Object3D } from "three";

export interface QualityTarget {
  readonly kit: { setQuality(q: QualityLevel): void };
  readonly renderer: { shadowMap: { enabled: boolean }; setPixelRatio(r: number): void };
  readonly scene: Object3D;
  readonly devicePixelRatio: number;
}

/**
 * Applies a quality preset to a live scene without remounting: the kit (lighting rig, effects and
 * water follow it), the shadow pass, the pixel ratio. Materials are recompiled only when the shadow
 * pass is toggled.
 */
export function applyQuality(target: QualityTarget, q: QualityLevel): void {
  const preset = QUALITY_PRESETS[q];
  target.kit.setQuality(q);
  const toggled = target.renderer.shadowMap.enabled !== preset.shadows;
  target.renderer.shadowMap.enabled = preset.shadows;
  target.renderer.setPixelRatio(Math.min(target.devicePixelRatio, preset.maxPixelRatio));
  if (!toggled) return;
  target.scene.traverse((object) => {
    const material = (object as { material?: Material | Material[] }).material;
    if (material === undefined) return;
    if (Array.isArray(material)) for (const m of material) m.needsUpdate = true;
    else material.needsUpdate = true;
  });
}
