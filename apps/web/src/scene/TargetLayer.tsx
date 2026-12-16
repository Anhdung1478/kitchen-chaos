import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Group } from "three";
import type { MatchRuntime } from "../game/runtime";
import { useRendererKit } from "./kit";
import { TargetDriver } from "./targetDriver";

/**
 * The target highlight, the action prompt and the world-anchored labels' projection: one
 * TargetDriver per kit and runtime, driven from one default-priority useFrame.
 */
export function TargetLayer({ runtime }: { runtime: MatchRuntime }) {
  const kit = useRendererKit();
  const ref = useRef<Group>(null);
  const driver = useRef<TargetDriver | null>(null);

  useEffect(() => {
    const group = ref.current;
    if (group === null) return;
    const made = new TargetDriver(kit, runtime, group);
    driver.current = made;
    return () => {
      driver.current = null;
      made.dispose();
    };
  }, [kit, runtime]);

  useFrame((state) => {
    driver.current?.frame(state.camera, state.size);
  });

  return <group ref={ref} />;
}
