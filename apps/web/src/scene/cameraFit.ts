import type { LevelRuntime } from "@kc/game-core";
import { DIMENSIONS, type CameraFitOptions } from "@kc/game-renderer";
import { Box3 } from "three";
import { hudLayoutFor } from "../ui/hudLayout";

/**
 * The box the camera frames: the floor from (0, 0, 0) to (width, back wall height, height).
 * Replaced by `LevelView.bounds` when the real kitchen scene arrives (Task 17).
 */
export function levelBox(level: LevelRuntime, out: Box3 = new Box3()): Box3 {
  out.min.set(0, 0, 0);
  out.max.set(level.width, DIMENSIONS.wallHeight.back, level.height);
  return out;
}

/** The HUD bands (the layout for this window size, see ui/hudLayout.ts) as fractions of the height. */
export function hudFitOptions(viewport: { width: number; height: number }): CameraFitOptions {
  const { height } = viewport;
  if (!(height > 0)) return { hudTop: 0, hudBottom: 0 };
  const layout = hudLayoutFor(viewport);
  return { hudTop: layout.band / height, hudBottom: layout.bottom / height };
}
