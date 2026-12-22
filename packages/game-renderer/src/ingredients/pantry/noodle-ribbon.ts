import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import type { PartSpec } from "../../geometry";
import { buildShape } from "../../geometry";
import type { ColorValue, Vec3 } from "../../types";

export interface RibbonLook {
  readonly width: number;
  readonly thickness: number;
  readonly color: ColorValue;
  /** The colour of both slanted sides. */
  readonly edge: ColorValue;
}

/** The two long sides and the face of a flat noodle through `points`, as separate geometries: [face, sides]. */
function ribbon(
  points: readonly Vec3[],
  { width, thickness }: RibbonLook,
  closed: boolean,
): [BufferGeometry, BufferGeometry] {
  const n = points.length;
  const at = (i: number): Vector3 =>
    new Vector3(...(points[closed ? (i + n) % n : Math.min(n - 1, Math.max(0, i))] ?? [0, 0, 0]));
  const up = new Vector3(0, 1, 0);
  // Four points across at every station: left foot, left edge of the face, right edge, right foot.
  const rows = Array.from({ length: closed ? n + 1 : n }, (_, i) => {
    const p = at(i);
    const side = at(i + 1)
      .sub(at(i - 1))
      .cross(up)
      .normalize();
    const corner = (across: number, y: number): Vector3 =>
      p
        .clone()
        .addScaledVector(side, across * width)
        .add(new Vector3(0, y, 0));
    return [
      corner(-0.5, -thickness),
      corner(-0.34, 0),
      corner(0.34, 0),
      corner(0.5, -thickness),
    ] as const;
  });
  const strip = (from: 0 | 1 | 2, out: number[]): void => {
    for (let i = 0; i + 1 < rows.length; i += 1) {
      const [a, b] = [rows[i], rows[i + 1]];
      if (!a || !b) continue;
      const to = (from + 1) as 1 | 2 | 3;
      for (const v of [a[from], a[to], b[from], a[to], b[to], b[from]]) out.push(v.x, v.y, v.z);
    }
  };
  const make = (sides: readonly (0 | 1 | 2)[]): BufferGeometry => {
    const data: number[] = [];
    for (const side of sides) strip(side, data);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(data, 3));
    return buildShape({ kind: "geometry", geometry });
  };
  return [make([1]), make([0, 2])];
}

/** A flat noodle as parts: a pale face and darker sides, which draw the line between it and the next one. */
export function noodleRibbon(
  points: readonly Vec3[],
  look: RibbonLook,
  closed = false,
): PartSpec[] {
  const [face, sides] = ribbon(points, look, closed);
  return [
    { shape: { kind: "geometry", geometry: face }, color: look.color },
    { shape: { kind: "geometry", geometry: sides }, color: look.edge },
  ];
}
