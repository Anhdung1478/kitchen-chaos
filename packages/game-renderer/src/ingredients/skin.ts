import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { deform, type PartSpec } from "../geometry";
import type { ColorValue, Vec3 } from "../types";

/**
 * The points of a ring round `centre`, one per angle (radians), at `radius` from it. `along` is the way the rings follow
 * each other and `up` the direction of angle 0, both of length 1; the rings then have their outside outside in `skin`.
 */
export function ring(
  centre: Vec3,
  along: Vec3,
  up: Vec3,
  radius: number,
  angles: readonly number[],
): Vec3[] {
  const side = new Vector3(...up).cross(new Vector3(...along));
  return angles.map((a) => {
    const [c, s] = [radius * Math.cos(a), radius * Math.sin(a)];
    return [
      centre[0] + up[0] * c + side.x * s,
      centre[1] + up[1] * c + side.y * s,
      centre[2] + up[2] * c + side.z * s,
    ];
  });
}

/**
 * A smooth closed skin through rings of equally many points, as one part per colour. `paint` gives the colour of the
 * facet between two rings (`row`) and two neighbouring points of them (`column`), so a mark has a sharp edge while the
 * light runs smoothly over it. A ring may be a single point: its flat facets are left out.
 */
export function skin(
  rings: readonly (readonly Vec3[])[],
  paint: (row: number, column: number) => ColorValue,
): PartSpec[] {
  const points: number[] = [];
  const colors: ColorValue[] = [];
  const add = (color: ColorValue, a: Vec3, b: Vec3, c: Vec3): void => {
    const [va, vb, vc] = [new Vector3(...a), new Vector3(...b), new Vector3(...c)];
    if (vb.sub(va).cross(vc.sub(va)).lengthSq() < 1e-16) return;
    points.push(...a, ...b, ...c);
    colors.push(color);
  };
  for (const [row, after] of rings.slice(1).entries()) {
    const before = rings[row] ?? [];
    if (before.length !== after.length) throw new Error("skin: rings of different lengths");
    for (let k = 0; k < after.length; k += 1) {
      const next = (k + 1) % after.length;
      const [a, b, c, d] = [before[k], after[k], after[next], before[next]];
      if (!a || !b || !c || !d) continue;
      const color = paint(row, k);
      add(color, a, b, c);
      add(color, a, c, d);
    }
  }
  const flat = new BufferGeometry();
  flat.setAttribute("position", new Float32BufferAttribute(points, 3));
  const whole = deform(flat, (p) => p);
  flat.dispose();
  const parts = [...new Set(colors)].map((color): PartSpec => {
    const geometry = new BufferGeometry();
    for (const name of ["position", "normal"]) {
      const from = whole.getAttribute(name).array;
      const own = colors.flatMap((c, t) => (c === color ? [...from.slice(t * 9, t * 9 + 9)] : []));
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(own), 3));
    }
    return { shape: { kind: "geometry", geometry }, color };
  });
  whole.dispose();
  return parts;
}
