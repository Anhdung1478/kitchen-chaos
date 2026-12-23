import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import type { Vec3 } from "../../types.js";

/** Four corners, counter-clockwise seen from outside. */
export type Quad = readonly [Vec3, Vec3, Vec3, Vec3];

/** Flat-shaded quads, two triangles each, as one geometry. */
export function quads(list: readonly Quad[]): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const u = new Vector3();
  const v = new Vector3();
  for (const quad of list) {
    const [a, b, , d] = quad;
    u.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    v.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = u.cross(v).normalize();
    for (const k of [0, 1, 2, 0, 2, 3] as const) {
      positions.push(...quad[k]);
      normals.push(n.x, n.y, n.z);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  return g;
}
