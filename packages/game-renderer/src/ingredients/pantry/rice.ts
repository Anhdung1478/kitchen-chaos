import { BufferGeometry, Float32BufferAttribute } from "three";
import { buildShape, createPrng, deform, type GeometryCache, type PartSpec } from "../../geometry";
import { FOOD, PALETTE } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, lyingOn, placeGroup } from "../helpers";

const C = FOOD.rice;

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

/** The body of the sack: plump at the foot, soft folds up to an open mouth. */
const SACK = [
  [0, 0],
  [0.13, 0.004],
  [0.165, 0.04],
  [0.172, 0.1],
  [0.15, 0.17],
  [0.138, 0.215],
  [0.15, 0.255],
] as const;
const MOUTH = { radius: 0.155, y: 0.26 } as const;
const SACK_HEAP: Heap = { radius: 0.142, height: 0.05, y: 0.247 };

/** The sack's body, soft and lumpy: seven folds run up the cloth. */
function sackBody(): BufferGeometry {
  return deform(
    buildShape({ kind: "lathe", points: SACK, segments: 21 }),
    ([x, y, z]): [number, number, number] => {
      const k = 1 + 0.05 * Math.min(1, y / 0.05) * Math.sin(7 * Math.atan2(z, x) + 5 * y);
      return [x * k, y, z * k];
    },
  );
}

/** The mouth, its cloth turned over in waves: a torus whose height and radius ripple seven times round. */
function rolledRim(): BufferGeometry {
  return deform(
    buildShape({
      kind: "torus",
      radius: MOUTH.radius,
      tube: 0.02,
      radialSegments: 5,
      tubularSegments: 28,
    }),
    ([x, y, z]): [number, number, number] => {
      // The torus lies in the xy plane; the ripple depends on the angle round its axis (z).
      const angle = Math.atan2(y, x);
      const k = 1 + 0.06 * Math.sin(7 * angle);
      return [x * k, y * k, z + 0.012 * Math.sin(7 * angle + 1)];
    },
  );
}

/** A wooden scoop stuck into the rice, its handle leaning out over the rim. */
const SCOOP: readonly PartSpec[] = placeGroup(
  [
    {
      shape: { kind: "capsule", radius: 0.017, length: 0.13, capSegments: 1, radialSegments: 6 },
      color: PALETTE.woodDark,
      position: [0, 0.08, 0],
    },
    {
      shape: { kind: "sphere", radius: 0.045, widthSegments: 8, heightSegments: 5 },
      color: PALETTE.woodDark,
      scale: [1, 1, 0.5],
    },
  ],
  [-0.3, 0, -0.85],
  [0.045, 0.288, -0.02],
);

/** The heap itself, without its grains. */
export const heapPart = (heap: Heap, color: number, foot = color): PartSpec => ({
  shape: {
    kind: "sphere",
    radius: heap.radius,
    widthSegments: 18,
    heightSegments: 6,
    thetaLength: Math.PI / 2,
  },
  color,
  ...(foot === color ? {} : { gradient: { axis: "y", from: foot, to: color } as const }),
  position: [0, heap.y, 0],
  scale: [1, heap.height / heap.radius, 1],
});

/** Raw rice: an open sack of rough cloth tied with a red band, white grains in its mouth and a wooden scoop in them. */
export function riceSack(geometries: GeometryCache): LookBuild {
  const body = geometries.get("pantry:rice-sack-body", sackBody);
  const rim = geometries.get("pantry:rice-sack-rim", rolledRim);
  const parts: PartSpec[] = [
    { shape: { kind: "geometry", geometry: body }, color: C.raw },
    {
      shape: { kind: "geometry", geometry: rim },
      color: C.rim,
      position: [0, MOUTH.y, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
    {
      shape: { kind: "torus", radius: 0.143, tube: 0.014, radialSegments: 4, tubularSegments: 16 },
      color: C.band,
      position: [0, 0.203, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
    heapPart(SACK_HEAP, C.grainShade),
    ...riceGrains(geometries, SACK_HEAP, { count: 48, seed: 31, size: 0.052, color: C.grain }),
    ...SCOOP,
  ];
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** The cooked rice, without what is under it: the part that shows in a bowl, on a plate and in a pot. */
export const RICE_HEAP: Heap = { radius: 0.143, height: 0.115, y: 0.1 };

/** Cooked rice: a heap of white grains, narrower at the foot, as it comes out of a bowl. */
export function riceMound(geometries: GeometryCache): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: {
        kind: "lathe",
        points: [
          [0.075, 0],
          [0.12, 0.055],
          [RICE_HEAP.radius, RICE_HEAP.y],
        ],
        segments: 18,
      },
      color: C.cookedShade,
    },
    heapPart(RICE_HEAP, C.cookedShade),
    ...riceGrains(geometries, RICE_HEAP, { count: 100, seed: 33, size: 0.046, color: C.cooked }),
  ];
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
