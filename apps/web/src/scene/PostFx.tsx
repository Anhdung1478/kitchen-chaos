import { QUALITY_PRESETS } from "@kc/game-renderer";
import { EffectComposer, N8AO } from "@react-three/postprocessing";
import type { JSX } from "react";
import { useSettings } from "../state/settings";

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
    </EffectComposer>
  );
}
