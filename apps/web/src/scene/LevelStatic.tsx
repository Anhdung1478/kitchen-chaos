// The real kitchen: the renderer's level (floor, walls, stations, environment, merged statics)
// built from the runtime's level, added to the scene in place (its station proxies freeze their
// transforms, so it is never moved) and disposed on unmount or when the kit or level changes.
import type { LevelRuntime } from "@kc/game-core";
import {
  buildLevel,
  dressBowls,
  getModelMeta,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { useEffect, useState } from "react";
import type { Object3D } from "three";
import { reportBlockouts } from "../game/graphicsInfo";
import { levelLayoutFrom } from "./levelLayout";

/** Merged static meshes and floors never move: their matrices are composed once, not every frame. */
export function freezeStatic(view: LevelView): void {
  const freeze = (o: Object3D): void => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  };
  freeze(view.root);
  for (const child of view.root.children) {
    if (child.name === "floor-a" || child.name === "floor-b") freeze(child);
    if (child.name === "static") {
      freeze(child);
      for (const mesh of child.children) freeze(mesh);
    }
  }
}

/** Placeholder (blockout) models in a built level, for the debug hook. */
export function countLevelBlockouts(view: LevelView): number {
  let n = 0;
  view.root.traverse((o) => {
    if (getModelMeta(o)?.blockout === true) n++;
  });
  return n;
}

/** The level view once built (null before), with its root added to `parent`. */
export function useLevelStatic(
  kit: RendererKit,
  parent: Object3D,
  level: LevelRuntime,
): LevelView | null {
  const [view, setView] = useState<LevelView | null>(null);
  useEffect(() => {
    const built = buildLevel(kit, levelLayoutFrom(level));
    for (const s of level.stations) dressBowls(built.station(s.id), kit, level.def.menu);
    freezeStatic(built);
    reportBlockouts("level", countLevelBlockouts(built));
    parent.add(built.root);
    setView(built);
    return () => {
      built.dispose();
      reportBlockouts("level", 0);
      setView((v) => (v === built ? null : v));
    };
  }, [kit, parent, level]);
  return view;
}
