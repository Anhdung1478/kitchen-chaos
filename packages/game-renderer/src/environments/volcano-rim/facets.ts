import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import type { PartSpec } from "../../geometry.js";
import type { ColorValue, Vec3 } from "../../types.js";

/** A point on the ground plane: x and z. */
export type Flat = readonly [x: number, z: number];

/** Flat-shaded triangles, each three points counter-clockwise seen from outside. */
export function facets(points: readonly Vec3[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(points.flat(), 3));
  g.computeVertexNormals();
  return g;
}

/** The same, with one colour for each point: for a mesh of its own (bakeParts gives a part one colour). */
export function paintedFacets(
  points: readonly Vec3[],
  colors: readonly ColorValue[],
): BufferGeometry {
  const g = facets(points);
  const c = new Color();
  g.setAttribute(
    "color",
    new Float32BufferAttribute(
      colors.flatMap((hex) => c.set(hex).toArray()),
      3,
    ),
  );
  return g;
}

/** The two triangles of a quad given counter-clockwise. */
export const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3[] => [a, b, c, a, c, d];

/** A convex flat polygon at height `y`, facing up; its corners run from +x towards -z (counter-clockwise from above). */
export function flatFan(corners: readonly Flat[], y: number): Vec3[] {
  const at = (i: number): Vec3 => {
    const [x, z] = corners[i] as Flat;
    return [x, y, z];
  };
  return corners.slice(2).flatMap((_, i) => [at(0), at(i + 1), at(i + 2)]);
}

/** A flat ring round the origin at height `y`, facing up; `inner` 0 is a disc. */
export function flatRing(inner: number, outer: number, y: number, segments: number): Vec3[] {
  const at = (radius: number, i: number): Vec3 => {
    const a = (i / segments) * Math.PI * 2;
    return [radius * Math.cos(a), y, -radius * Math.sin(a)];
  };
  return Array.from({ length: segments }, (_, i) =>
    inner === 0
      ? [at(0, i), at(outer, i), at(outer, i + 1)]
      : quad(at(inner, i), at(outer, i), at(outer, i + 1), at(inner, i + 1)),
  ).flat();
}

/** A part of facets in one colour. */
export const facetPart = (points: readonly Vec3[], color: ColorValue): PartSpec => ({
  shape: { kind: "geometry", geometry: facets(points) },
  color,
});
