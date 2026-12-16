import { useFrame } from "@react-three/fiber";
import { useEffect } from "react";
import type { MatchRuntime } from "../game/runtime";
import { clearFrame, publishFrame } from "./frameBus";
import { useRendererKit } from "./kit";

/**
 * The one per-frame entry point: one runtime frame per animation frame, published on the frame
 * bus, then exactly one kit.update with the real camera. Priority −1 runs it before every
 * default-priority callback and keeps R3F's automatic rendering (a positive priority would stop it).
 * On unmount the bus forgets the last frame, so no layer reads a dead runtime's frame.
 */
export function RuntimeDriver({ runtime }: { runtime: MatchRuntime }): null {
  const kit = useRendererKit();
  useEffect(() => clearFrame, [runtime]);
  useFrame((state, dt) => {
    publishFrame(runtime.frame(performance.now()));
    kit.update(dt, state.camera);
  }, -1);
  return null;
}
