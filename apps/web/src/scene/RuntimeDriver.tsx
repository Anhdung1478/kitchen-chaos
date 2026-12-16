import { useFrame } from "@react-three/fiber";
import type { MatchRuntime } from "../game/runtime";
import { publishFrame } from "./frameBus";
import { useRendererKit } from "./kit";

/**
 * The one per-frame entry point: one runtime frame per animation frame, published on the frame
 * bus, then exactly one kit.update with the real camera. Priority −1 runs it before every
 * default-priority callback and keeps R3F's automatic rendering (a positive priority would stop it).
 */
export function RuntimeDriver({ runtime }: { runtime: MatchRuntime }): null {
  const kit = useRendererKit();
  useFrame((state, dt) => {
    publishFrame(runtime.frame(performance.now()));
    kit.update(dt, state.camera);
  }, -1);
  return null;
}
