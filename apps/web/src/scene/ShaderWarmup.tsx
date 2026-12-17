import type { LevelView } from "@kc/game-renderer";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { WebGLRenderTarget } from "three";
import { reportWarmup, setProgramCounter } from "../game/graphicsInfo";

/**
 * Precompiles the scene's shader programs once the level (and so, in the same commit, the chefs,
 * items and effects) is built, so the first rendered frame does not stall on compilation. It uses
 * compileAsync (the KHR_parallel_shader_compile path) and never waits on it: the simulation, input
 * and countdown run meanwhile. A result that arrives after unmount or a newer warm-up is dropped.
 *
 * three keys a program on the output colour space and tone mapping, and both depend only on whether
 * a render target is bound (WebGLPrograms.getParameters): with none, the renderer's sRGB output and
 * tone mapping; with any non-XR target, the linear working space and no tone mapping. The composer
 * (High quality) renders the scene into a target, so while it is on, a small private target is
 * bound for the synchronous part of the compile call (compile gathers and starts every program
 * there; compileAsync only polls afterwards). Size, type and samples do not enter the key.
 *
 * It runs again when the level changes (a new match) and when the shadow pass or the composer is
 * toggled, the quality changes that alter the programs. Shadow depth programs are not covered:
 * three builds them in the first shadow pass, which cannot be run without drawing a frame.
 */
export function ShaderWarmup({
  levelView,
  shadows,
  postprocessing,
}: {
  levelView: LevelView | null;
  shadows: boolean;
  postprocessing: boolean;
}): null {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    setProgramCounter(() => gl.info.programs?.length ?? 0);
    return () => setProgramCounter(null);
  }, [gl]);
  useEffect(() => {
    reportWarmup(false);
    if (levelView === null) return undefined;
    let cancelled = false;
    const target = postprocessing ? new WebGLRenderTarget(1, 1) : null;
    const previous = gl.getRenderTarget();
    try {
      if (target !== null) gl.setRenderTarget(target);
      // Best effort: a failed warm-up only means the programs compile on their first draw.
      gl.compileAsync(scene, camera).then(
        () => {
          if (!cancelled) reportWarmup(true);
        },
        () => undefined,
      );
    } catch {
      // A synchronous failure must not break the scene.
    } finally {
      if (target !== null) {
        gl.setRenderTarget(previous);
        target.dispose();
      }
    }
    return () => {
      cancelled = true;
      reportWarmup(false);
    };
    // `shadows` and `postprocessing` are dependencies on purpose: toggling them changes the programs.
  }, [gl, scene, camera, levelView, shadows, postprocessing]);
  return null;
}
