import { Box3, OrthographicCamera, Scene, type Object3D } from "three";
import type { LevelId } from "../keys";
import type { RendererKit } from "../kit";
import { fitGameCamera } from "./camera";
import { createLightingRig } from "./lighting";

export interface IconStage {
  readonly scene: Scene;
  readonly camera: OrthographicCamera;
  frame(object: Object3D, padding?: number): void;
  dispose(): void;
}

/** A square scene with the game's angle and lighting, for rendering recipe and ingredient icons. */
export function createIconStage(kit: RendererKit, theme: LevelId = "starter-kitchen"): IconStage {
  const scene = new Scene();
  const rig = createLightingRig(kit, theme, { shadows: false });
  scene.add(rig.root);
  scene.background = rig.background;
  // Icons must be colour-true: the rig's fog is deliberately not applied.
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  let current: Object3D | null = null;
  const box = new Box3();

  const frame = (object: Object3D, padding = 0.08): void => {
    if (current && current !== object) scene.remove(current);
    scene.add(object);
    current = object;
    object.updateMatrixWorld(true);
    box.setFromObject(object);
    const longest = box.isEmpty()
      ? 0
      : Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
    fitGameCamera(
      camera,
      box,
      { width: 1, height: 1 },
      { margin: Math.max(padding, 0) * longest, hudTop: 0, hudBottom: 0 },
    );
  };

  let disposed = false;
  let untrack: () => void = () => undefined;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    untrack();
    if (current) scene.remove(current);
    current = null;
    scene.remove(rig.root);
    rig.dispose();
  };
  untrack = kit.own({ dispose });
  return { scene, camera, frame, dispose };
}
