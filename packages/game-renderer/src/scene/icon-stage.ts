import { Box3, OrthographicCamera, Scene, Vector3, type Object3D } from "three";
import type { LevelTheme } from "../keys";
import type { RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import { fitGameCamera } from "./camera";
import { createLightingRig } from "./lighting";

export interface IconStage {
  readonly scene: Scene;
  readonly camera: OrthographicCamera;
  frame(object: Object3D, padding?: number): void;
  dispose(): void;
}

const PORTRAIT_DIR = new Vector3(0.28, 0.34, 0.9).normalize();
const PORTRAIT_DISTANCE = 20;

/** Frames a chef from the front, a little above and to the side, so its face shows and not only its hat. */
function fitPortraitCamera(camera: OrthographicCamera, box: Box3, padding: number): void {
  if (box.isEmpty()) return;
  // Aimed at the middle: any bias in the square frame would only add empty space on the other side.
  const centre = box.getCenter(new Vector3());
  camera.position.copy(centre).addScaledVector(PORTRAIT_DIR, PORTRAIT_DISTANCE);
  camera.up.set(0, 1, 0);
  camera.lookAt(centre);
  camera.updateMatrixWorld(true);

  let half = 0.001;
  const corner = new Vector3();
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        half = Math.max(half, Math.abs(corner.x), Math.abs(corner.y));
      }
    }
  }
  const extent = half * (1 + Math.max(padding, 0));
  camera.left = -extent;
  camera.right = extent;
  camera.top = extent;
  camera.bottom = -extent;
  camera.near = 0.1;
  camera.far = PORTRAIT_DISTANCE * 3;
  camera.zoom = 1;
  camera.updateProjectionMatrix();
}

/**
 * A square scene with the game's lighting, for rendering icons. Chefs are framed with a front-3/4 portrait camera;
 * every other model (dishes, ingredients) with the game camera's angle.
 */
export function createIconStage(
  kit: RendererKit,
  theme: LevelTheme = "starter-kitchen",
): IconStage {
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
    if (getModelMeta(object)?.family === "chef") {
      fitPortraitCamera(camera, box, padding);
      return;
    }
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
