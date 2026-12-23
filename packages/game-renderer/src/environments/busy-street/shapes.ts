import { BufferGeometry, Float32BufferAttribute } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bakeParts, type PartSpec } from "../../geometry.js";
import { boxFaces, type Face } from "../../stations/shared.js";
import type { ColorValue, Vec3 } from "../../types.js";

/*
 * Short ways to write the parts of the street's models.
 */

type Point = readonly [x: number, z: number];

/** Every face but the bottom one, which stands on something. */
const STANDING: readonly Face[] = ["px", "nx", "py", "pz", "nz"];
export const ALL_FACES: readonly Face[] = ["px", "nx", "py", "ny", "pz", "nz"];

/** A square-edged box from corner to corner, without a bottom unless `faces` says so: 2 triangles a face. */
export function block(
  from: Vec3,
  to: Vec3,
  color: ColorValue,
  faces: readonly Face[] = STANDING,
): PartSpec {
  return { shape: { kind: "geometry", geometry: boxFaces(from, to, faces) }, color };
}

/** A box with softened edges round `position`. */
export function box(
  size: Vec3,
  position: Vec3,
  color: ColorValue,
  rotation: Vec3 = [0, 0, 0],
  radius = 0.02,
): PartSpec {
  return { shape: { kind: "roundedBox", size, radius, segments: 1 }, color, position, rotation };
}

/** A square-edged box of `size` round `position`, turned: 12 triangles where `box` has 108. */
export function slab(
  size: Vec3,
  position: Vec3,
  color: ColorValue,
  rotation: Vec3 = [0, 0, 0],
): PartSpec {
  const [x, y, z] = size;
  return {
    ...block([-x / 2, -y / 2, -z / 2], [x / 2, y / 2, z / 2], color, ALL_FACES),
    position,
    rotation,
  };
}

export function ball(
  radius: number,
  position: Vec3,
  color: ColorValue,
  scale: Vec3 | number = 1,
  segments: readonly [number, number] = [10, 8],
): PartSpec {
  return {
    shape: {
      kind: "sphere",
      radius,
      widthSegments: segments[0],
      heightSegments: segments[1],
    },
    color,
    position,
    scale,
  };
}

/** An upright cylinder (or cone) round `position`; turn it with `rotation`. */
export function tube(
  radii: number | readonly [top: number, bottom: number],
  height: number,
  position: Vec3,
  color: ColorValue,
  rotation: Vec3 = [0, 0, 0],
  radialSegments = 10,
): PartSpec {
  const [radiusTop, radiusBottom] = typeof radii === "number" ? [radii, radii] : radii;
  return {
    shape: { kind: "cylinder", radiusTop, radiusBottom, height, radialSegments },
    color,
    position,
    rotation,
  };
}

/** A straight round bar from `a` to `b`. */
export function bar(
  a: Vec3,
  b: Vec3,
  radius: number,
  color: ColorValue,
  radialSegments = 5,
): PartSpec {
  return wire([a, b], radius, color, 1, radialSegments);
}

/** A bent round bar, rope or cable through `points`. */
export function wire(
  points: readonly Vec3[],
  radius: number,
  color: ColorValue,
  tubularSegments = points.length * 2,
  radialSegments = 5,
): PartSpec {
  return { shape: { kind: "tube", points, radius, tubularSegments, radialSegments }, color };
}

/** The convex shape `outline` (x, z; either way round) lying at height `y`, seen from above. */
export function flat(outline: readonly Point[], y: number, color: ColorValue): PartSpec {
  const positions: number[] = [];
  const add = ([x, z]: Point): void => {
    positions.push(x, y, z);
  };
  let area = 0;
  outline.forEach(([x, z], i) => {
    const [nx, nz] = outline[(i + 1) % outline.length] as Point;
    area += x * nz - nx * z;
  });
  // In x and z a triangle that faces up turns the other way than in x and y.
  const points = area > 0 ? [...outline].reverse() : outline;
  const [first] = points as readonly [Point, ...Point[]];
  for (let i = 1; i + 1 < points.length; i += 1) {
    add(first);
    add(points[i] as Point);
    add(points[i + 1] as Point);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  return { shape: { kind: "geometry", geometry }, color };
}

/** A flat rectangle from (x0, z0) to (x1, z1) at height `y`. */
export function flatRect(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  color: ColorValue,
): PartSpec {
  return flat(
    [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ],
    y,
    color,
  );
}

/** Parts modelled round their own origin, and where that origin stands. */
export interface Stand {
  readonly parts: readonly PartSpec[];
  readonly at: Vec3;
  /** Turn round the vertical axis. */
  readonly yaw?: number;
}

/** One geometry of every stand, each turned and moved to its place. */
export function bakeStands(stands: readonly Stand[]): BufferGeometry {
  const baked = stands.map(({ parts, at, yaw = 0 }) =>
    bakeParts(parts)
      .rotateY(yaw)
      .translate(...at),
  );
  const merged = mergeGeometries(baked);
  for (const geometry of baked) geometry.dispose();
  if (merged === null) throw new Error("bakeStands: the parts could not be merged");
  return merged;
}
