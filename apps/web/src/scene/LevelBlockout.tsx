import type { LevelRuntime } from "@kc/game-core";
import { useEffect, useRef } from "react";
import type { Group } from "three";
import { buildBlockoutLevel, disposeObjectTree } from "./blockout";

/** The blockout kitchen, built imperatively into a group and disposed on unmount. */
export function LevelBlockout({ level }: { level: LevelRuntime }) {
  const ref = useRef<Group>(null);
  useEffect(() => {
    const group = ref.current;
    if (group === null) return;
    const built = buildBlockoutLevel(level);
    group.add(built);
    return () => {
      group.remove(built);
      disposeObjectTree(built);
    };
  }, [level]);
  return <group ref={ref} />;
}
