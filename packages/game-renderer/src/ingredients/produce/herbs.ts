import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { ColorValue, Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { skin } from "../skin";
import { centred, leafOutline, placeGroup, rotationFromAxes, spread } from "./shared";

const C = FOOD.herbs;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** The bunch is laid out 0.4 long and drawn this much larger. */
const SIZE = 1.1;

/** One leaf along x from its stalk: a pointed oval, folded a little along its vein, its tip hanging. */
function leaf(length: number, width: number, color: ColorValue): PartSpec[] {
  const rows = spread(5, 0, 1).map((t): Vec3[] => {
    const half = (width / 2) * Math.sin(Math.PI * t ** 0.8) ** 0.85;
    const x = length * t;
    const y = length * 0.16 * Math.sin(Math.PI * t * 0.9) - length * 0.05 * t;
    const vein = Math.min(half * 0.3, 0.0035);
    const rise = half * 0.3;
    return [
      [x, y - 0.006, 0],
      [x, y + rise, half],
      [x, y, vein],
      [x, y, -vein],
      [x, y + rise, -half],
    ];
  });
  return skin(rows, (_row, column) => (column === 2 ? C.vein : color));
}

/** The leaves of the fan: where the stalk starts, the way it points (degrees), how much it rises, its size, young or not. */
const LEAVES: readonly (readonly [
  x: number,
  y: number,
  z: number,
  yaw: number,
  rise: number,
  size: number,
  young: boolean,
])[] = [
  // the undermost ones, spread widest
  [-0.02, 0.03, 0.045, 74, 4, 0.95, false],
  [-0.02, 0.03, -0.045, -74, 4, 0.95, false],
  [0.045, 0.03, 0.075, 42, 4, 1, false],
  [0.045, 0.03, -0.075, -42, 4, 1, false],
  [0.075, 0.035, 0.03, 14, 4, 1, false],
  [0.075, 0.035, -0.03, -14, 4, 1, false],
  // the young ones on top of them
  [-0.03, 0.065, 0.03, 50, 14, 0.86, true],
  [-0.03, 0.065, -0.03, -50, 14, 0.86, true],
  [0.04, 0.07, 0.035, 25, 10, 0.86, true],
  [0.04, 0.07, -0.035, -25, 10, 0.86, true],
  [-0.03, 0.085, 0, 0, 20, 0.95, true],
];

/** Bunch of herbs along x: three stems tied with string at the -x end, spreading into a fan of large leaves. */
export function herbsRaw(): LookBuild {
  const tie: Vec3 = [-0.1, 0.03, 0];
  const parts: PartSpec[] = [-1, 0, 1].map((side) => ({
    shape: {
      kind: "tube",
      points: [
        [-0.185, 0.014 + (side === 0 ? 0.012 : 0), side * 0.03],
        [tie[0], tie[1], side * 0.012],
        [-0.01, 0.045, side * 0.05],
        [0.08, 0.04, side * 0.1],
      ],
      radius: 0.011,
      radiusEnd: 0.007,
      tubularSegments: 6,
      radialSegments: 6,
    },
    color: C.stem,
  }));
  parts.push({
    shape: { kind: "torus", radius: 0.022, tube: 0.011, radialSegments: 5, tubularSegments: 10 },
    color: C.string,
    position: tie,
    rotation: [0, Math.PI / 2, 0],
  });
  for (const [x, y, z, yaw, rise, size, young] of LEAVES) {
    parts.push(
      ...placeGroup(
        leaf(0.145 * size, 0.1 * size, young ? C.leafLight : C.raw),
        [0, rad(-yaw), rad(rise)],
        [x, y, z],
      ),
    );
  }
  const sized = parts.map((part): PartSpec => {
    const [x, y, z] = part.position ?? [0, 0, 0];
    return { ...part, scale: SIZE, position: [x * SIZE, y * SIZE, z * SIZE] };
  });
  return { parts: centred(sized), material: "matte", layer: "topping", pieces: 1 };
}

/** Radius of the round heap of chopped herbs and how flat it is. */
const HEAP = { radius: 0.15, squash: 0.185 } as const;
const FLECKS = 30;

/** Chopped herbs: a dark heap of many small bits, and one whole sprig left on it: a stem with pairs of pointed leaves. */
export function herbsChopped(): LookBuild {
  const { radius, squash } = HEAP;
  const parts: PartSpec[] = [
    {
      shape: { kind: "sphere", radius, widthSegments: 14, heightSegments: 8 },
      color: C.choppedMound,
      scale: [1, squash, 1],
      position: [0, radius * squash, 0],
    },
  ];
  for (let i = 0; i < FLECKS; i += 1) {
    // Golden-angle steps outwards: evenly spread without a pattern.
    const r = 0.15 * Math.sqrt((i + 0.4) / FLECKS);
    const angle = i * 2.4;
    const top = radius * squash + squash * Math.sqrt(Math.max(0, radius ** 2 - r ** 2));
    parts.push({
      shape: { kind: "extrude", outline: leafOutline(0.052, 0.036, 2), depth: 0.007 },
      color: [C.chopped, C.choppedMound, C.choppedLight][i % 3] ?? C.chopped,
      position: [r * Math.cos(angle), top + 0.004, r * Math.sin(angle)],
      rotation: rotationFromAxes(
        [Math.cos(angle * 1.7), i % 2 === 0 ? 0.24 : -0.22, Math.sin(angle * 1.7)],
        [Math.sin(angle * 1.7), 0.2, -Math.cos(angle * 1.7)],
      ),
    });
  }
  const y = 2 * radius * squash + 0.012;
  const sprig: PartSpec[] = [
    {
      shape: { kind: "capsule", radius: 0.009, length: 0.24, capSegments: 1, radialSegments: 5 },
      color: C.stem,
      rotation: [0, 0, Math.PI / 2],
    },
    ...(
      [
        [-0.02, 60],
        [-0.02, -60],
        [0.05, 52],
        [0.05, -52],
        [0.12, 0],
      ] as const
    ).map(([x, turn]): PartSpec => ({
      shape: { kind: "extrude", outline: leafOutline(0.1, 0.056, 4), depth: 0.008 },
      color: C.sprig,
      position: [x + 0.05 * Math.cos(rad(turn)), 0.004, -0.05 * Math.sin(rad(turn))],
      rotation: [-Math.PI / 2, 0, rad(turn)],
    })),
  ];
  parts.push(...placeGroup(sprig, [0, rad(24), 0], [-0.02, y, 0]));
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: FLECKS + 2 };
}
