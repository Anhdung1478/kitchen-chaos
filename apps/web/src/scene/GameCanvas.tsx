import {
  createRendererKit,
  QUALITY_PRESETS,
  RENDER_SETTINGS,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { Canvas } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { setActiveGraphics } from "../game/graphicsInfo";
import type { MatchRuntime } from "../game/runtime";
import { useSettings } from "../state/settings";
import { KitContext } from "./kit";
import { KitchenScene } from "./KitchenScene";
import { Lighting } from "./Lighting";
import { PostFx } from "./PostFx";
import { QualityApplier } from "./QualityApplier";
import { RuntimeDriver } from "./RuntimeDriver";
import { TargetLayer } from "./TargetLayer";

const GL = {
  powerPreference: "high-performance",
  toneMapping: RENDER_SETTINGS.toneMapping,
  toneMappingExposure: RENDER_SETTINGS.toneMappingExposure,
  outputColorSpace: RENDER_SETTINGS.outputColorSpace,
} as const;

/**
 * The match's WebGL canvas: one renderer kit for its lifetime (disposed on unmount, so a new
 * runtime's canvas gets a fresh one), the per-frame driver, the camera fit and the scene layers.
 */
export function GameCanvas({ runtime }: { runtime: MatchRuntime }) {
  const quality = useSettings((s) => s.value.graphics.quality);
  const [kit, setKit] = useState<RendererKit | null>(null);
  const [levelView, setLevelView] = useState<LevelView | null>(null);
  // A context attribute: fixed when the canvas is made (off at low quality), so a quality change
  // reaches it on the next match's canvas.
  const [antialias] = useState(() => useSettings.getState().value.graphics.quality !== "low");
  const gl = useMemo(() => ({ ...GL, antialias }), [antialias]);
  const preset = QUALITY_PRESETS[quality];

  // Made in an effect, not a memo, so StrictMode's mount, unmount, mount disposes the first kit and
  // makes a second one instead of reusing a disposed kit.
  useEffect(() => {
    const made = createRendererKit({ quality: useSettings.getState().value.graphics.quality });
    setKit(made);
    return () => made.dispose();
  }, []);

  useEffect(() => {
    setActiveGraphics({
      quality,
      antialias,
      shadows: preset.shadows,
      maxPixelRatio: preset.maxPixelRatio,
    });
    return () => setActiveGraphics(null);
  }, [quality, antialias, preset]);

  return (
    <Canvas
      orthographic
      shadows="percentage"
      dpr={[1, preset.maxPixelRatio]}
      gl={gl}
      frameloop="always"
    >
      {kit !== null && !kit.disposed ? (
        <KitContext.Provider value={kit}>
          <RuntimeDriver runtime={runtime} />
          <QualityApplier />
          {levelView === null ? null : (
            <Lighting levelId={runtime.start.levelId} bounds={levelView.bounds} />
          )}
          <KitchenScene runtime={runtime} onLevelView={setLevelView} />
          <TargetLayer runtime={runtime} />
          <PostFx />
        </KitContext.Provider>
      ) : null}
    </Canvas>
  );
}
