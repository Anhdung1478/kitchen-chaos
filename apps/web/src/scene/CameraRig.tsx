import type { LevelRuntime } from "@kc/game-core";
import { fitGameCamera } from "@kc/game-renderer";
import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import { OrthographicCamera } from "three";
import { hudFitOptions, levelBox } from "./cameraFit";

/**
 * Fits R3F's default orthographic camera to the level between the HUD bands, on mount and on every
 * canvas size change. The renderer owns the 55° pose and the fit; `manual` stops R3F from resetting
 * the frustum to pixel units on resize.
 */
export function CameraRig({ level }: { level: LevelRuntime }): null {
  const camera = useThree((s) => s.camera);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  useLayoutEffect(() => {
    if (!(camera instanceof OrthographicCamera)) return;
    camera.manual = true;
    const viewport = { width, height };
    fitGameCamera(camera, levelBox(level), viewport, hudFitOptions(viewport));
  }, [camera, level, width, height]);
  return null;
}
