import { RENDER_SETTINGS, type LevelView } from "@kc/game-renderer";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { WebGLRenderTarget, type BufferGeometry } from "three";
import { reportFailedPrograms, reportWarmup, setProgramCounter } from "../game/graphicsInfo";
import {
  compileComposedScene,
  compileComposer,
  compileShadowDepth,
  LinkCheck,
  programsReady,
  ShadowDepthStandIns,
  withTarget,
} from "./ShaderWarmupPrograms";

/** The frame priority that makes this component the canvas's renderer (R3F stops its own render). */
export const WARMUP_RENDER_PRIORITY = 1;
/** The longest the scene is held back after its compile was issued, whatever the phase says. */
export const MAX_HOLD_MS = 6000;
/** Frames drawn before `warmedUp` may be reported: the composer starts drawing a frame after the scene is shown. */
const SHOWN_FRAMES_BEFORE_WARM = 2;

/** What the warm-up needs of the composer (postprocessing's EffectComposer). */
export interface ComposerLike {
  readonly passes: readonly object[];
}

interface Owned {
  standIns: ShadowDepthStandIns;
  geometries: BufferGeometry[];
  /** Bound while compiling what is drawn into a buffer (only its being bound enters the key). */
  target: WebGLRenderTarget;
  links: LinkCheck;
}

/** Runs `fn` with the renderer's own tone mapping, which a mounted composer turns off. */
function withToneMapping(gl: { toneMapping: number }, fn: () => void): void {
  const mounted = gl.toneMapping;
  gl.toneMapping = RENDER_SETTINGS.toneMapping;
  try {
    fn();
  } finally {
    gl.toneMapping = mounted;
  }
}

/** A composer with its effect passes in place (the render pass alone is not enough). */
function composerBuilt(composer: ComposerLike | null | undefined): composer is ComposerLike {
  return composer !== null && composer !== undefined && composer.passes.length > 1;
}

/**
 * Renders the match scene, and holds it back until it can be drawn without a stall.
 *
 * A draw with a program the driver has not finished linking waits for it on the main thread: the
 * whole first frame used to (0.3 s at Low to 1.8 s at High, the countdown stopped meanwhile). So once
 * the level is built (and, in the same commit, the chefs, items and effects), every program the
 * first frames need is issued at once (with KHR_parallel_shader_compile three only starts the compile
 * and link; issuing them costs a few milliseconds even at High on the busiest level) and, until they
 * are all ready, nothing is drawn: the canvas stays clear, the match screen's backdrop and countdown
 * show through it, then the kitchen appears complete. The simulation, input, network and countdown
 * never wait for this: they run in other frame callbacks and outside the canvas. The hold ends anyway
 * when `mayHold()` turns false (play has started, or a rejoin mid-match) or after MAX_HOLD_MS: a late
 * compile is better than a hidden kitchen.
 *
 * Issued programs: the scene's materials; at shadow qualities, the shadow pass's depth programs
 * (ShadowDepthStandIns); while the composer is on (`postprocessing`, High), its passes' programs, and
 * the scene's are keyed as the composer draws them (compileComposedScene). three keys a program on
 * the output colour space and tone mapping, which depend only on whether a render target is bound
 * (with none, the renderer's sRGB output and tone mapping; with a target, the linear working space
 * and no tone mapping, but for SceneRenderPass), so a small private target is bound where the real
 * draw has one. The composer does the drawing at High;
 * this component tells it when to start (`onPresented`).
 *
 * Shadow and composer toggles mid-match issue again but never hide the scene. Each program's link
 * status is read once it is ready (LinkCheck: a failure is reported on the console and counted in
 * the debug hook's `failed`). `warmedUp` (debug hook) turns true once the scene is shown and every
 * program is ready and linked.
 */
export function ShaderWarmup({
  levelView,
  shadows,
  postprocessing,
  composer = () => null,
  mayHold = () => false,
  onPresented,
  composerWaiting = false,
  onComposerWarm,
}: {
  levelView: LevelView | null;
  shadows: boolean;
  postprocessing: boolean;
  /** The composer while it exists (High). */
  composer?: () => ComposerLike | null | undefined;
  /** Whether the scene may still be held back: true before play starts. */
  mayHold?: () => boolean;
  /** Told when the scene starts being shown (true) and when a new level hides it again (false). */
  onPresented?: (presented: boolean) => void;
  /**
   * A composer switched on mid-match (Settings → High) that may not draw yet (GameCanvas keeps it
   * disabled): its first frame would wait for its programs. Meanwhile the warm-up draws the plain
   * scene every frame, with the renderer's own tone mapping (the mounted composer turns it off), so
   * the picture never freezes and looks as at Medium until the composer takes over.
   */
  composerWaiting?: boolean;
  /**
   * Told every frame while `composerWaiting`, once the composer's programs are compiled and ready
   * (or MAX_HOLD_MS after the wait began, or the composer is off again): it may then draw.
   */
  onComposerWarm?: () => void;
}): null {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  // What was last issued (the frame compares it with the props, so a re-render never shows a level
  // before its compile is issued) and whether the scene is shown yet.
  const gate = useRef({
    level: null as LevelView | null,
    shadows: false,
    postprocessing: false,
    composerDue: false,
    shown: false,
    heldSince: 0,
    shownFrames: 0,
    reported: false,
    /** When the current composer wait began (0: not waiting). */
    waitSince: 0,
  });
  // Kept until the canvas goes: freeing a stand-in would release the programs three shares with it.
  const owned = useRef<Owned | null>(null);

  useEffect(() => {
    setProgramCounter(() => gl.info.programs?.length ?? 0);
    const mine: Owned = {
      standIns: new ShadowDepthStandIns(),
      geometries: [],
      target: new WebGLRenderTarget(1, 1),
      links: new LinkCheck(),
    };
    // Bound once now, while the GPU is idle: the first bind asks the driver about render-target
    // extensions, a call that waits for the GPU and would otherwise wait behind the compile.
    try {
      withTarget(gl, mine.target, () => undefined);
    } catch {
      // Nothing to prime without a working context.
    }
    owned.current = mine;
    return () => {
      setProgramCounter(null);
      reportWarmup(false);
      reportFailedPrograms(0);
      owned.current = null;
      mine.standIns.dispose();
      for (const g of mine.geometries) g.dispose();
      mine.target.dispose();
    };
  }, [gl]);

  // Not warmed up from the moment the scene or its passes change (the frame then issues again).
  useEffect(() => {
    reportWarmup(false);
  }, [levelView, shadows, postprocessing]);

  useFrame(() => {
    const g = gate.current;
    const own = owned.current;
    if (levelView === null || own === null) return;
    if (g.level !== levelView || g.shadows !== shadows || g.postprocessing !== postprocessing) {
      const newLevel = g.level !== levelView;
      if (newLevel && g.shown) {
        g.shown = false;
        onPresented?.(false);
      }
      g.level = levelView;
      g.shadows = shadows;
      g.postprocessing = postprocessing;
      g.composerDue = postprocessing;
      g.reported = false;
      reportWarmup(false);
      // The hold's cap counts from this level's first frame: a toggle during the hold does not extend it.
      if (newLevel) g.heldSince = performance.now();
      try {
        if (postprocessing) compileComposedScene(gl, scene, camera, own.target);
        else withTarget(gl, null, () => gl.compile(scene, camera));
        if (shadows) compileShadowDepth(gl, scene, camera, own.standIns, own.target);
        // The composer switched on mid-match: the plain scene drawn while it waits, as at Medium.
        if (postprocessing && g.shown) withToneMapping(gl, () => gl.compile(scene, camera));
      } catch {
        // Best effort: what failed to compile here compiles on its first draw.
      }
    }
    if (g.composerDue) {
      const built = composer();
      if (composerBuilt(built)) {
        g.composerDue = false;
        try {
          own.geometries.push(compileComposer(gl, built, own.target));
        } catch {
          // As above.
        }
      }
    }
    if (!composerWaiting) g.waitSince = 0;
    else {
      if (g.waitSince === 0) g.waitSince = performance.now();
      if (
        !postprocessing ||
        (!g.composerDue && programsReady(gl)) ||
        performance.now() - g.waitSince >= MAX_HOLD_MS
      ) {
        onComposerWarm?.();
      }
    }
    if (!g.shown) {
      const waiting = g.composerDue || !programsReady(gl);
      if (waiting && mayHold() && performance.now() - g.heldSince < MAX_HOLD_MS) return;
      g.shown = true;
      g.shownFrames = 0;
      onPresented?.(true);
    }
    if (!postprocessing) gl.render(scene, camera);
    else if (composerWaiting) withToneMapping(gl, () => gl.render(scene, camera));
    if (own.links.run(gl) > 0) reportFailedPrograms(own.links.failed);
    // A few frames in, the composer has drawn too and made whatever it still needed.
    g.shownFrames += 1;
    if (
      !g.reported &&
      !g.composerDue &&
      g.shownFrames > SHOWN_FRAMES_BEFORE_WARM &&
      own.links.failed === 0 &&
      programsReady(gl)
    ) {
      g.reported = true;
      reportWarmup(true);
    }
  }, WARMUP_RENDER_PRIORITY);
  return null;
}
