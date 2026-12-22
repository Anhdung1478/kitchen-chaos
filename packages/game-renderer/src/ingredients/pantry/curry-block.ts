import type { BufferGeometry } from "three";
import { buildShape, deform, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, placeGroup } from "../helpers";

const C = FOOD["curry-block"];

const BASE = { size: [0.33, 0.05, 0.225], y: 0.012 } as const;
const SEGMENT = { size: [0.098, 0.036, 0.098], pitch: 0.105 } as const;

/** Six thick squares in two rows of three on a darker base. */
function tablet(): PartSpec[] {
  const parts: PartSpec[] = [
    {
      shape: { kind: "roundedBox", size: BASE.size, radius: 0.012 },
      color: C.base,
      position: [0, BASE.y + BASE.size[1] / 2, 0],
    },
  ];
  for (const col of [-1, 0, 1]) {
    for (const row of [-0.5, 0.5]) {
      parts.push({
        shape: { kind: "roundedBox", size: SEGMENT.size, radius: 0.017 },
        color: C.raw,
        position: [
          col * SEGMENT.pitch,
          BASE.y + BASE.size[1] + SEGMENT.size[1] / 2 - 0.004,
          row * SEGMENT.pitch,
        ],
      });
    }
  }
  return parts;
}

/** Torn foil: a sheet with a jagged edge, crumpled up and down. */
function foil(outline: readonly (readonly [number, number])[], crumple: number): BufferGeometry {
  return deform(buildShape({ kind: "extrude", outline, depth: 0.006 }), ([x, y, z]): Vec3 => [
    x,
    y,
    z + crumple * Math.sin(37 * x + 23 * y) * Math.min(1, Math.hypot(x, y) / 0.1),
  ]);
}

/** Raw curry: a mustard tablet scored in six, lying on its torn foil, one corner of the foil still folded over it. */
export function curryBlock(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: {
        kind: "geometry",
        geometry: foil(
          [
            [-0.205, -0.125],
            [-0.15, -0.15],
            [-0.08, -0.13],
            [-0.01, -0.155],
            [0.07, -0.135],
            [0.14, -0.155],
            [0.21, -0.13],
            [0.195, -0.05],
            [0.215, 0.03],
            [0.19, 0.09],
            [0.2, 0.14],
            [0.1, 0.125],
            [0.02, 0.145],
            [-0.09, 0.125],
            [-0.17, 0.145],
            [-0.2, 0.08],
            [-0.185, 0.01],
            [-0.21, -0.06],
          ],
          0.007,
        ),
      },
      color: C.foil,
      position: [0, 0.012, 0],
      rotation: [-Math.PI / 2, 0, 0],
      scale: 0.98,
    },
    ...tablet(),
    {
      shape: {
        kind: "extrude",
        outline: [
          [0, 0],
          [0.13, 0],
          [0.1, 0.035],
          [0.105, 0.06],
          [0.065, 0.07],
          [0.05, 0.105],
          [0, 0.13],
        ],
        depth: 0.006,
        bevel: 0.002,
      },
      color: C.foilShade,
      position: [-0.172, 0.1, 0.12],
      rotation: [-Math.PI / 2, 0, 0],
    },
  ];
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** The pool of sauce, about 0.2 wide, its edge running out in five soft lobes. */
export function curryPool(): PartSpec {
  const pool = deform(
    buildShape({
      kind: "lathe",
      points: [
        [0.196, 0],
        [0.2, 0.018],
        [0.185, 0.04],
        [0.15, 0.05],
        [0, 0.05],
      ],
      segments: 40,
    }),
    ([x, y, z]): Vec3 => {
      const angle = Math.atan2(z, x);
      const k = 1 - 0.07 * (0.5 + 0.5 * Math.sin(5 * angle + 0.6));
      return [x * k, y, z * k];
    },
  );
  return { shape: { kind: "geometry", geometry: pool }, color: C.sauce };
}

/** Coconut cream stirred into the sauce: a spiral that thins out towards its end. */
export function creamSwirl(radius: number, y: number, turns = 1.6): PartSpec {
  const steps = 26;
  return {
    shape: {
      kind: "tube",
      points: Array.from({ length: steps + 1 }, (_, i): Vec3 => {
        const t = i / steps;
        const angle = -0.6 + t * turns * Math.PI * 2;
        const r = radius * (0.12 + 0.88 * t);
        return [r * Math.cos(angle), 0, r * Math.sin(angle)];
      }),
      radius: 0.016,
      radiusEnd: 0.004,
      tubularSegments: steps,
      radialSegments: 5,
    },
    color: C.swirl,
    position: [0, y, 0],
    scale: [1, 0.3, 1],
  };
}

/** Cooked curry: a pool of brown-orange sauce with a swirl of cream, on the liquid layer. */
export function currySauce(): LookBuild {
  return {
    parts: [curryPool(), creamSwirl(0.09, 0.05, 1.3)],
    material: "liquid",
    layer: "liquid",
    pieces: 1,
  };
}

/** Three squares of the block, half melted, that stand out of the sauce at `y`. */
export function meltingSquares(y: number, scale = 1): PartSpec[] {
  return (
    [
      [-0.12, 0.04, 0.4],
      [0.085, -0.1, -0.35],
      [0.085, 0.105, 0.9],
    ] as const
  ).flatMap(([x, z, turn]) =>
    placeGroup(
      [
        {
          shape: { kind: "roundedBox", size: SEGMENT.size, radius: 0.017 },
          color: C.raw,
          scale: 0.75 * scale,
        },
      ],
      [0.3, turn, 0.15],
      [x * scale, y, z * scale],
    ),
  );
}
