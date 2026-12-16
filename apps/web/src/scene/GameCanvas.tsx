import type { LevelRuntime } from "@kc/game-core";
import {
  createRendererKit,
  QUALITY_PRESETS,
  RENDER_SETTINGS,
  type QualityLevel,
  type RendererKit,
} from "@kc/game-renderer";
import { Canvas } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { Object3D } from "three";
import type { MatchRuntime } from "../game/runtime";
import { useSettings } from "../state/settings";
import { CameraRig } from "./CameraRig";
import { ChefsLayer } from "./ChefsLayer";
import { KitContext } from "./kit";
import { LevelBlockout } from "./LevelBlockout";
import { RuntimeDriver } from "./RuntimeDriver";
import { TargetLayer } from "./TargetLayer";

const GL = {
  antialias: true,
  powerPreference: "high-performance",
  toneMapping: RENDER_SETTINGS.toneMapping,
  toneMappingExposure: RENDER_SETTINGS.toneMappingExposure,
  outputColorSpace: RENDER_SETTINGS.outputColorSpace,
} as const;

/** Placeholder lights until the renderer's lighting rig (Task 22): a sky fill and one sun. */
function BlockoutLights({ level, quality }: { level: LevelRuntime; quality: QualityLevel }) {
  const preset = QUALITY_PRESETS[quality];
  const target = useMemo(() => new Object3D(), []);
  const reach = Math.max(level.width, level.height) * 0.75;
  return (
    <group position={[level.width / 2, 0, level.height / 2]}>
      <hemisphereLight args={["#FFF8EC", "#8B5E3C", 1.6]} />
      <primitive object={target} />
      <directionalLight
        position={[4, 12, 7]}
        intensity={2.2}
        target={target}
        castShadow={preset.shadows}
        shadow-mapSize={[Math.max(preset.shadowMapSize, 1), Math.max(preset.shadowMapSize, 1)]}
        shadow-radius={preset.shadowRadius}
        shadow-bias={-0.0005}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={0.5}
        shadow-camera-far={40}
      />
    </group>
  );
}

/**
 * The match's WebGL canvas: one renderer kit for its lifetime (disposed on unmount, so a new
 * runtime's canvas gets a fresh one), the per-frame driver, the camera fit and the scene layers.
 */
export function GameCanvas({ runtime }: { runtime: MatchRuntime }) {
  const quality = useSettings((s) => s.value.graphics.quality);
  const [kit, setKit] = useState<RendererKit | null>(null);

  // Made in an effect, not a memo, so StrictMode's mount, unmount, mount disposes the first kit and
  // makes a second one instead of reusing a disposed kit.
  useEffect(() => {
    const made = createRendererKit({ quality: useSettings.getState().value.graphics.quality });
    setKit(made);
    return () => made.dispose();
  }, []);

  useEffect(() => {
    kit?.setQuality(quality);
  }, [kit, quality]);

  return (
    <Canvas
      orthographic
      shadows="percentage"
      dpr={[1, QUALITY_PRESETS[quality].maxPixelRatio]}
      gl={GL}
      frameloop="always"
    >
      {kit !== null && !kit.disposed ? (
        <KitContext.Provider value={kit}>
          <RuntimeDriver runtime={runtime} />
          <CameraRig level={runtime.level} />
          <BlockoutLights level={runtime.level} quality={quality} />
          <LevelBlockout level={runtime.level} />
          <ChefsLayer players={runtime.start.players} />
          <TargetLayer runtime={runtime} />
        </KitContext.Provider>
      ) : null}
    </Canvas>
  );
}
