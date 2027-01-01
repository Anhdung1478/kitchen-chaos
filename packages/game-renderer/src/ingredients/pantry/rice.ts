import { BufferGeometry, Float32BufferAttribute } from "three";
import { createPrng, type GeometryCache, type PartSpec } from "../../geometry";
import type { Vec3 } from "../../types";
import { lyingOn } from "../helpers";

/** A heap of cooked rice and the grains on it. */

/** One grain, seen from above: a ridge along x with two slopes. Its underside lies in the heap and is left out. */
function grain(length: number, width: number, height: number): BufferGeometry {
  const [l, w] = [length / 2, width / 2];
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      // prettier-ignore
      [
        -l, 0, 0, 0, 0, w, 0, height, 0,
        0, 0, w, l, 0, 0, 0, height, 0,
        l, 0, 0, 0, 0, -w, 0, height, 0,
        0, 0, -w, -l, 0, 0, 0, height, 0,
      ],
      3,
    ),
  );
  return geometry;
}

/** Half of an ellipsoid `radius` wide and `height` tall that stands on `y`. */
export interface Heap {
  readonly radius: number;
  readonly height: number;
  readonly y: number;
}

/**
 * Grains all over a heap, each lying on the slope in a direction of its own. They are the white of the rice; the heap
 * under them is a shade darker, so that every grain is seen.
 */
export function riceGrains(
  geometries: GeometryCache,
  heap: Heap,
  { count, seed, size, color }: { count: number; seed: number; size: number; color: number },
): PartSpec[] {
  const shape = geometries.get(`pantry:grain:${size}`, () => grain(size, size * 0.5, size * 0.17));
  const next = createPrng(seed);
  return Array.from({ length: count }, (_, i) => {
    // Golden-angle steps spread the grains evenly without a pattern.
    const angle = i * 2.39996 + next() * 0.3;
    const up = 1 - (0.8 * (i + 0.5)) / count;
    const out = Math.sqrt(1 - up * up);
    const position: Vec3 = [
      heap.radius * out * Math.cos(angle),
      heap.y + heap.height * up - 0.001,
      heap.radius * out * Math.sin(angle),
    ];
    const normal: Vec3 = [
      (out * Math.cos(angle)) / heap.radius,
      up / heap.height,
      (out * Math.sin(angle)) / heap.radius,
    ];
    const turn = next() * Math.PI;
    return {
      shape: { kind: "geometry", geometry: shape },
      color,
      position,
      rotation: lyingOn(normal, turn),
    };
  });
}

/** The heap itself, without its grains. */
export const heapPart = (heap: Heap, color: number): PartSpec => ({
  shape: {
    kind: "sphere",
    radius: heap.radius,
    widthSegments: 18,
    heightSegments: 6,
    thetaLength: Math.PI / 2,
  },
  color,
  position: [0, heap.y, 0],
  scale: [1, heap.height / heap.radius, 1],
});
