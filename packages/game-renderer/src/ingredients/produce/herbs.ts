import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred, leafOutline, placeGroup, rotationFromAxes } from "./shared";

const C = FOOD.herbs;
const rad = (deg: number): number => (deg * Math.PI) / 180;

const STEM_LENGTH = 0.3;
const YAWS = [-38, -19, 0, 19, 38] as const;

/** Height of a stem above the table at fraction t of its length: a gentle arch. */
const archAt = (t: number): number => 0.02 + 0.1 * t * (1 - 0.5 * t);

/** Bunch of herbs along x: five curved stems tied with red twine at the -x end, each with three leaves. */
export function herbsRaw(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "torus", radius: 0.04, tube: 0.02, radialSegments: 4, tubularSegments: 12 },
      color: C.twine,
      position: [0.05, 0.03, 0],
      rotation: [0, Math.PI / 2, 0],
    },
  ];
  YAWS.forEach((yawDeg, s) => {
    const a = rad(yawDeg);
    const at = (t: number): [number, number, number] => [
      STEM_LENGTH * t * Math.cos(a),
      archAt(t),
      STEM_LENGTH * t * Math.sin(a),
    ];
    parts.push({
      shape: {
        kind: "tube",
        points: [at(0), at(0.35), at(0.7), at(1)],
        radius: 0.008,
        tubularSegments: 6,
        radialSegments: 4,
      },
      color: C.stem,
    });
    [0.45, 0.7, 0.95].forEach((t, j) => {
      const side = (j + s) % 2 === 0 ? 1 : -1;
      const beta = rad(30 + 10 * j);
      const tangent: [number, number, number] = [
        Math.cos(a) * STEM_LENGTH,
        (archAt(t + 0.01) - archAt(t - 0.01)) / 0.02,
        Math.sin(a) * STEM_LENGTH,
      ];
      const width: [number, number, number] = [
        -Math.sin(a) * side * Math.cos(beta),
        Math.sin(beta),
        Math.cos(a) * side * Math.cos(beta),
      ];
      const norm = Math.hypot(...tangent);
      const along = tangent.map((v) => v / norm) as [number, number, number];
      const [px, py, pz] = at(t);
      parts.push({
        shape: { kind: "extrude", outline: leafOutline(0.105, 0.064), depth: 0.008 },
        color: C.raw,
        position: [
          px + along[0] * 0.045 + width[0] * 0.03,
          py + along[1] * 0.045 + width[1] * 0.03,
          pz + along[2] * 0.045 + width[2] * 0.03,
        ],
        rotation: rotationFromAxes(along, width),
      });
    });
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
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
