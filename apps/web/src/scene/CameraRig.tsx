import { fitGameCamera } from "@kc/game-renderer";
import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import { OrthographicCamera, type Box3 } from "three";
import { hudFitOptions } from "./cameraFit";

/**
 * Fits R3F's default orthographic camera to the level's bounds (LevelView.bounds: the grid with its
 * walls) between the HUD bands, on mount and on every canvas size change. The renderer owns the 55°
 * pose and the fit; `manual` stops R3F from resetting the frustum to pixel units on resize.
 */
export function CameraRig({ bounds }: { bounds: Box3 }): null {
  const camera = useThree((s) => s.camera);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  useLayoutEffect(() => {
    if (!(camera instanceof OrthographicCamera)) return;
    camera.manual = true;
    const viewport = { width, height };
    fitGameCamera(camera, bounds, viewport, hudFitOptions(viewport));
  }, [camera, bounds, width, height]);
  return null;
}
