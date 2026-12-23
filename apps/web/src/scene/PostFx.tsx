import { QUALITY_PRESETS } from "@kc/game-renderer";
import { Bloom, EffectComposer, N8AO } from "@react-three/postprocessing";
import type { EffectComposer as EffectComposerImpl } from "postprocessing";
import type { JSX, Ref } from "react";
import type { Camera, Scene } from "three";
import type { GraphicsQuality } from "../net/protocol";
import { useSettings } from "../state/settings";
import { SceneRenderPass } from "./SceneRenderPass";

/** Whether the composer (and so an off-screen scene render) is on: High quality only. */
export function postFxActive(quality: GraphicsQuality): boolean {
  return QUALITY_PRESETS[quality].ao !== null;
}

/** Outside the component: a new function would make the composer anew. */
const renderPass = (scene: Scene, camera: Camera) => new SceneRenderPass(scene, camera);

/**
 * Ambient occlusion and bloom, mounted at High quality only (the preset's `ao` is null below it). The composer
 * draws the frame only while `enabled`: off while ShaderWarmup holds the scene back. It has no tone mapping of its own:
 * SceneRenderPass leaves that to the scene's materials, as at the other qualities.
 */
export function PostFx({
  enabled = true,
  composerRef,
}: {
  enabled?: boolean;
  /** Given the composer while it exists. */
  composerRef?: Ref<EffectComposerImpl>;
}): JSX.Element | null {
  const quality = useSettings((s) => s.value.graphics.quality);
  const { ao, bloom } = QUALITY_PRESETS[quality];
  if (ao === null || bloom === null) return null;
  return (
    <EffectComposer multisampling={4} enabled={enabled} ref={composerRef} renderPass={renderPass}>
      <N8AO
        aoRadius={ao.aoRadius}
        distanceFalloff={ao.distanceFalloff}
        intensity={ao.intensity}
        quality={ao.quality}
        halfRes={ao.halfRes}
      />
      <Bloom
        mipmapBlur
        luminanceThreshold={bloom.threshold}
        intensity={bloom.intensity}
        radius={bloom.radius}
      />
    </EffectComposer>
  );
}
