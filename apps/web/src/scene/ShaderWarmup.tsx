import type { LevelView } from "@kc/game-renderer";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { reportWarmup } from "../game/graphicsInfo";

/**
 * Precompiles the scene's shader programs once the level (and so, in the same commit, the chefs,
 * items and effects) is built, so the first rendered frame does not stall on compilation. It uses
 * compileAsync (the KHR_parallel_shader_compile path) and never waits on it: the simulation, input
 * and countdown run meanwhile. It runs again only when the shadow pass is toggled, the one quality
 * change that makes three recompile every material. A result that arrives after unmount is dropped.
 */
export function ShaderWarmup({
  levelView,
  shadows,
}: {
  levelView: LevelView | null;
  shadows: boolean;
}): null {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (levelView === null) return undefined;
    let cancelled = false;
    // Best effort: a failed warm-up only means the programs compile on their first draw.
    gl.compileAsync(scene, camera).then(
      () => {
        if (!cancelled) reportWarmup(true);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      reportWarmup(false);
    };
    // `shadows` is a dependency on purpose: toggling it makes the programs differ.
  }, [gl, scene, camera, levelView, shadows]);
  return null;
}
