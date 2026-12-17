import { QUALITY_PRESETS } from "@kc/game-renderer";
import { EffectComposer, N8AO, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import type { JSX } from "react";
import type { GraphicsQuality } from "../net/protocol";
import { useSettings } from "../state/settings";

/** Whether the composer (and so an off-screen scene render) is on: High quality only. */
export function postFxActive(quality: GraphicsQuality): boolean {
  return QUALITY_PRESETS[quality].ao !== null;
}

/** Ambient occlusion, mounted at High quality only (the preset's `ao` is null below it). */
export function PostFx(): JSX.Element | null {
  const quality = useSettings((s) => s.value.graphics.quality);
  const ao = QUALITY_PRESETS[quality].ao;
  if (ao === null) return null;
  return (
    <EffectComposer multisampling={4}>
      <N8AO
        aoRadius={ao.aoRadius}
        distanceFalloff={ao.distanceFalloff}
        intensity={ao.intensity}
        quality={ao.quality}
        halfRes={ao.halfRes}
      />
      {/* The composer turns the renderer's tone mapping off, so it is applied here, last
          (the renderer's RENDER_SETTINGS.toneMapping is NeutralToneMapping; PostFx.test checks it). */}
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    </EffectComposer>
  );
}
