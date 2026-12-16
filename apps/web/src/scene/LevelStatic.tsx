// The real kitchen: the renderer's level (floor, walls, stations, environment, merged statics)
// built from the runtime's level, added to the scene in place (its station proxies freeze their
// transforms, so it is never moved) and disposed on unmount or when the kit or level changes.
import type { LevelRuntime } from "@kc/game-core";
import { buildLevel, type LevelView, type RendererKit } from "@kc/game-renderer";
import { useEffect, useState } from "react";
import type { Object3D } from "three";
import { levelLayoutFrom } from "./levelLayout";

/** The level view once built (null before), with its root added to `parent`. */
export function useLevelStatic(
  kit: RendererKit,
  parent: Object3D,
  level: LevelRuntime,
  levelId: string,
): LevelView | null {
  const [view, setView] = useState<LevelView | null>(null);
  useEffect(() => {
    const built = buildLevel(kit, levelLayoutFrom(level, levelId));
    parent.add(built.root);
    setView(built);
    return () => {
      built.dispose();
      setView((v) => (v === built ? null : v));
    };
  }, [kit, parent, level, levelId]);
  return view;
}
