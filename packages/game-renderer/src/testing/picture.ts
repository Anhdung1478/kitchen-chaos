import { Mesh, Vector3, type Object3D } from "three";
import { CAMERA_ELEVATION_DEG } from "../scene/camera";
import type { Vec3 } from "../types";

/** What one pixel of a picture shows: the triangle in front. */
export interface PicturePixel {
  /** The name of its mesh, and which triangle of that mesh it is, counted from 0. */
  readonly mesh: string;
  readonly triangle: number;
  /** The colours of its corners (linear rgb). */
  readonly corners: readonly [Vec3, Vec3, Vec3];
}

/**
 * A picture of a model as the game camera sees it, without light: for every pixel of a `size` x `size` square the
 * triangle in front, null where there is none. `span` is the width of the square in tiles, centred on the model's
 * origin (raised to `centreY`). It lets a headless test ask what of a model can be seen.
 */
export function takePicture(
  object: Object3D,
  size: number,
  span: number,
  centreY = 0.05,
): readonly (PicturePixel | null)[] {
  const pixels: (PicturePixel | null)[] = Array.from({ length: size * size }, () => null);
  const depths = new Float64Array(size * size).fill(-Infinity);
  const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
  const sin = Math.sin(elevation);
  const cos = Math.cos(elevation);
  const p = new Vector3();
  object.updateMatrixWorld(true);
  object.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const { geometry } = node;
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const count = geometry.index ? geometry.index.count : position.count;
    const at = (i: number): number => (geometry.index ? geometry.index.getX(i) : i);
    /** Screen x, screen y (down) and closeness to the camera of a vertex, in pixels. */
    const project = (i: number): Vec3 => {
      p.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
      const y = p.y - centreY;
      const scale = size / span;
      return [
        size / 2 + p.x * scale,
        size / 2 - (y * cos - p.z * sin) * scale,
        (y * sin + p.z * cos) * scale,
      ];
    };
    const rgb = (i: number): Vec3 => [color.getX(i), color.getY(i), color.getZ(i)];
    for (let t = 0; t + 2 < count; t += 3) {
      const [ia, ib, ic] = [at(t), at(t + 1), at(t + 2)];
      const [a, b, c] = [project(ia), project(ib), project(ic)];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      // Screen y points down, so a triangle facing the camera has a negative area; the back faces are not drawn.
      if (area >= 0) continue;
      let pixel: PicturePixel | undefined;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
      const x1 = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
      const y1 = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          const [px, py] = [x + 0.5, y + 0.5];
          const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
          const v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
          const w = 1 - u - v;
          if (u < 0 || v < 0 || w < 0) continue;
          const depth = u * a[2] + v * b[2] + w * c[2];
          const slot = y * size + x;
          if (depth <= (depths[slot] ?? 0)) continue;
          depths[slot] = depth;
          pixel ??= { mesh: node.name, triangle: t / 3, corners: [rgb(ia), rgb(ib), rgb(ic)] };
          pixels[slot] = pixel;
        }
      }
    }
  });
  return pixels;
}
