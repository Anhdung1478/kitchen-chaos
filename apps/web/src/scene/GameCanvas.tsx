import {
  createRendererKit,
  QUALITY_PRESETS,
  RENDER_SETTINGS,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { Canvas, type RootState } from "@react-three/fiber";
import type { EffectComposer } from "postprocessing";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WebGLRenderer } from "three";
import { reportReducedMotion, setActiveGraphics } from "../game/graphicsInfo";
import type { MatchRuntime } from "../game/runtime";
import { useMatchHud } from "../state/matchHud";
import { useSettings } from "../state/settings";
import { motionOn } from "../ui/motion";
import styles from "./GameCanvas.module.css";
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

/**
 * Shader logs are read in every build but a production one (shaderLogsWanted): reading one waits for
 * the GPU, a stall behind every compile in flight at match start. ShaderWarmup's LinkCheck still
 * reports a failed link in production.
 */
function readShaderLogs(gl: WebGLRenderer): void {
  gl.debug.checkShaderErrors = shaderLogsWanted();
}

/**
 * Puts a still picture in the place of the canvas, which loses its own when it leaves the page: the
 * match then fades into the next screen (app/handover.ts). `draw` draws the last frame once more, as a
 * canvas can be copied only in the turn it was drawn in.
 */
export function leaveStill(canvas: HTMLCanvasElement, draw: () => void): void {
  if (!motionOn()) return;
  try {
    draw();
    const still = document.createElement("canvas");
    still.width = canvas.width;
    still.height = canvas.height;
    still.style.cssText = canvas.style.cssText;
    const paper = still.getContext("2d");
    if (paper === null) return;
    paper.drawImage(canvas, 0, 0);
    canvas.replaceWith(still);
  } catch {
    // Without a picture the dark ground of the scene fades.
  }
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
  // The composer (High), for the warm-up to compile its passes before it first draws.
  const composerRef = useRef<EffectComposer | null>(null);
  // @react-three/postprocessing sets the ref to `undefined` (not null) until its composer exists:
  // the getter returns null until then, and the warm-up compiles the passes once it has them.
  const composer = useCallback(() => composerRef.current ?? null, []);
  const root = useRef<RootState | null>(null);
  const onCreated = useCallback((state: RootState) => {
    readShaderLogs(state.gl);
    root.current = state;
  }, []);
  const composed = presented && postOn && !composerWaits;
  const drawn = useRef({ presented, composed });
  useLayoutEffect(() => {
    drawn.current = { presented, composed };
  });
  useLayoutEffect(
    () => () => {
      const state = root.current;
      if (state === null || !drawn.current.presented) return;
      const passes = drawn.current.composed ? composerRef.current : null;
      leaveStill(state.gl.domElement, () => {
        if (passes) passes.render();
        else state.gl.render(state.scene, state.camera);
      });
    },
    [],
  );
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
    <div className={styles.scene} data-shown={presented || undefined}>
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
              onPresented={setPresented}
              composerWaiting={composerWaits}
              onComposerWarm={onComposerWarm}
            />
            <TargetLayer runtime={runtime} />
            <PostFx enabled={presented && !composerWaits} composerRef={composerRef} />
          </KitContext.Provider>
        ) : null}
      </Canvas>
      <div aria-hidden className={styles.vignette} data-theme={runtime.level.def.theme} />
    </div>
  );
}
