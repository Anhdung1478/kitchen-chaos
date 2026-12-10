import { Box3, Vector3, type OrthographicCamera } from "three";

export const CAMERA_ELEVATION_DEG = 55 as const;

export interface CameraFitOptions {
  /** World units added on every side of the projected content. Default 0.4. */
  readonly margin?: number;
  /** Fraction of the viewport height covered by the top HUD band. Default 0.16. */
  readonly hudTop?: number;
  /** Fraction covered by the bottom HUD band. Default 0.04. */
  readonly hudBottom?: number;
}

const ELEVATION = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
const SIN = Math.sin(ELEVATION);
const COS = Math.cos(ELEVATION);
const DISTANCE = 50;
/** Keeps the usable fraction positive when the HUD bands are absurdly large. */
const MIN_USABLE_FRACTION = 0.05;
/** Smallest projected extent, in world units, so a point-like box never gives a zero-size frustum. */
const MIN_EXTENT = 1e-3;

/**
 * Orthographic camera above and in front (+z) at 55 degrees, framing `bounds` between the HUD bands.
 * The fixed pose (elevation, distance, near, far, up, zoom) is always applied, looking at the bounds
 * centre, or at the origin when the bounds are empty. For a viewport that is zero, negative or not
 * finite, or empty bounds, the frustum is left as it was: the caller must refit once the viewport
 * becomes valid.
 */
export function fitGameCamera(
  camera: OrthographicCamera,
  bounds: Box3,
  viewport: { readonly width: number; readonly height: number },
  options: CameraFitOptions = {},
): void {
  const { margin = 0.4, hudTop = 0.16, hudBottom = 0.04 } = options;
  const { width, height } = viewport;
  const usableBounds = !bounds.isEmpty();
  const centreX = usableBounds ? (bounds.min.x + bounds.max.x) / 2 : 0;
  const centreZ = usableBounds ? (bounds.min.z + bounds.max.z) / 2 : 0;

  camera.up.set(0, 1, 0);
  camera.position.set(centreX, SIN * DISTANCE, centreZ + COS * DISTANCE);
  camera.lookAt(centreX, 0, centreZ);
  camera.zoom = 1;
  camera.near = 0.1;
  camera.far = 200;
  const validViewport =
    width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height);
  if (!validViewport || !usableBounds) {
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    return;
  }

  // Camera space: right = +x, up = (0, cos, -sin).
  let minX = Infinity;
  let maxX = -Infinity;
  let minU = Infinity;
  let maxU = -Infinity;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const right = x - centreX;
        const up = y * COS - (z - centreZ) * SIN;
        minX = Math.min(minX, right);
        maxX = Math.max(maxX, right);
        minU = Math.min(minU, up);
        maxU = Math.max(maxU, up);
      }
    }
  }
  const extentW = Math.max(maxX - minX + 2 * margin, MIN_EXTENT);
  const extentH = Math.max(maxU - minU + 2 * margin, MIN_EXTENT);

  const usable = Math.max(1 - hudTop - hudBottom, MIN_USABLE_FRACTION);
  const aspect = width / height;
  const frustumH = Math.max(extentH / usable, extentW / aspect);
  const frustumW = frustumH * aspect;

  // The content centre must land at the centre of the band between the HUDs.
  const shift = (minU + maxU) / 2 + ((hudTop - hudBottom) / 2) * frustumH;
  camera.position.addScaledVector(new Vector3(0, COS, -SIN), shift);

  camera.left = -frustumW / 2;
  camera.right = frustumW / 2;
  camera.top = frustumH / 2;
  camera.bottom = -frustumH / 2;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

/** Screen pixels covered by one world unit of the floor's horizontal axis. 0 for a degenerate frustum. */
export function pixelsPerTile(camera: OrthographicCamera, viewportHeight: number): number {
  const span = camera.top - camera.bottom;
  return span > 0 ? (viewportHeight * camera.zoom) / span : 0;
}
