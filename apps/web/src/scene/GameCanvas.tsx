import {
  createRendererKit,
  QUALITY_PRESETS,
  RENDER_SETTINGS,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { Canvas } from "@react-three/fiber";
import type { EffectComposer } from "postprocessing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WebGLRenderer } from "three";
import { reportReducedMotion, setActiveGraphics } from "../game/graphicsInfo";
import type { MatchRuntime } from "../game/runtime";
import { useMatchHud } from "../state/matchHud";
import { useSettings } from "../state/settings";
import { KitContext } from "./kit";
import { KitchenScene } from "./KitchenScene";
import { Lighting } from "./Lighting";
import { PostFx, postFxActive } from "./PostFx";
import { QualityApplier } from "./QualityApplier";
import { prefersReducedMotion, subscribeReducedMotion } from "./reducedMotion";
import { RuntimeDriver } from "./RuntimeDriver";
import { ShaderWarmup } from "./ShaderWarmup";
import { shaderLogsWanted } from "./ShaderWarmupPrograms";
import { TargetLayer } from "./TargetLayer";
import { thumbnails } from "./thumbnails";

/**
 * Shader logs are read in every build but a production one (shaderLogsWanted): reading one waits for
 * the GPU, a stall behind every compile in flight at match start. ShaderWarmup's LinkCheck still
 * reports a failed link in production.
 */
function onCreated({ gl }: { gl: WebGLRenderer }): void {
  gl.debug.checkShaderErrors = shaderLogsWanted();
}

/** The scene may be held back (ShaderWarmup) only until play starts: before and during the countdown. */
export function sceneMayHold(): boolean {
  const phase = useMatchHud.getState().phase;
  return phase === "none" || phase === "countdown";
}

const GL = {
  powerPreference: "high-performance",
  toneMapping: RENDER_SETTINGS.toneMapping,
  toneMappingExposure: RENDER_SETTINGS.toneMappingExposure,
  outputColorSpace: RENDER_SETTINGS.outputColorSpace,
} as const;

/**
 * The match's WebGL canvas: one renderer kit for its lifetime (disposed on unmount, so a new
 * runtime's canvas gets a fresh one), the per-frame driver, the camera fit and the scene layers.
 * ShaderWarmup draws the scene (or holds it back while its programs compile); the composer takes
 * over the drawing at High once the scene is shown.
 */
export function GameCanvas({ runtime }: { runtime: MatchRuntime }) {
  const quality = useSettings((s) => s.value.graphics.quality);
  const [kit, setKit] = useState<RendererKit | null>(null);
  const [levelView, setLevelView] = useState<LevelView | null>(null);
  // Whether ShaderWarmup shows the scene yet; the composer (High) starts drawing with it.
  const [presented, setPresented] = useState(false);
  // Whether the GPU has finished the first frames of the shown scene (ShaderWarmup's onSettled).
  const [settled, setSettled] = useState(false);
  const onPresented = useCallback((on: boolean) => {
    setPresented(on);
    if (!on) setSettled(false);
  }, []);
  const onSettled = useCallback(() => setSettled(true), []);
  // A composer switched on while the scene is shown (Settings → High mid-match) draws only once the
  // warm-up has its programs ready: its first frame would otherwise wait for them (a 0.33 s task
  // measured). The warm-up draws the plain scene meanwhile, and tells every frame once it may draw
  // (so a toggle between two frames cannot leave it disabled).
  const postOn = postFxActive(quality);
  const [postSeen, setPostSeen] = useState(postOn);
  const [composerWaits, setComposerWaits] = useState(false);
  if (postSeen !== postOn) {
    setPostSeen(postOn);
    setComposerWaits(postOn && presented);
  }
  const onComposerWarm = useCallback(() => setComposerWaits(false), []);
  // The icon service waits until then: its image reads wait for the GPU process, which is busy with
  // the scene's compiles and first frames until then (161-739 ms reads measured).
  useEffect(() => {
    thumbnails.setHeld(!settled);
    return () => thumbnails.setHeld(false);
  }, [settled]);
  // The composer (High), for the warm-up to compile its passes before it first draws.
  const composerRef = useRef<EffectComposer | null>(null);
  // @react-three/postprocessing sets the ref to `undefined` (not null) until its composer exists:
  // the getter returns null until then, and the warm-up compiles the passes once it has them.
  const composer = useCallback(() => composerRef.current ?? null, []);
  // A context attribute: fixed when the canvas is made (off at low quality), so a quality change
  // reaches it on the next match's canvas.
  const [antialias] = useState(() => useSettings.getState().value.graphics.quality !== "low");
  const gl = useMemo(() => ({ ...GL, antialias }), [antialias]);
  const preset = QUALITY_PRESETS[quality];

  // Made in an effect, not a memo, so StrictMode's mount, unmount, mount disposes the first kit and
  // makes a second one instead of reusing a disposed kit.
  useEffect(() => {
    const made = createRendererKit({
      quality: useSettings.getState().value.graphics.quality,
      reducedMotion: prefersReducedMotion(),
    });
    reportReducedMotion(made.reducedMotion);
    // The operating system's preference, followed while the match is open.
    const stopFollowing = subscribeReducedMotion((on) => {
      made.setReducedMotion(on);
      reportReducedMotion(on);
    });
    setKit(made);
    return () => {
      stopFollowing();
      reportReducedMotion(null);
      made.dispose();
    };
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
      onCreated={onCreated}
    >
      {kit !== null && !kit.disposed ? (
        <KitContext.Provider value={kit}>
          <RuntimeDriver runtime={runtime} />
          <QualityApplier />
          <Lighting theme={runtime.level.def.theme} bounds={levelView?.bounds ?? null} />
          <KitchenScene runtime={runtime} onLevelView={setLevelView} />
          <ShaderWarmup
            levelView={levelView}
            shadows={preset.shadows}
            postprocessing={postOn}
            composer={composer}
            mayHold={sceneMayHold}
            onPresented={onPresented}
            onSettled={onSettled}
            composerWaiting={composerWaits}
            onComposerWarm={onComposerWarm}
          />
          <TargetLayer runtime={runtime} />
          <PostFx enabled={presented && !composerWaits} composerRef={composerRef} />
        </KitContext.Provider>
      ) : null}
    </Canvas>
  );
}
