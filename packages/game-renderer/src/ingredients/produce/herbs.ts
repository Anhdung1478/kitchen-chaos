import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import { PIECE_LAYOUTS } from "../../style/proportions";
import { pieces } from "../common";
import type { LookBuild } from "../common";
import { centred, leafOutline, rotationFromAxes } from "./shared";

const C = FOOD.herbs;
const rad = (deg: number): number => (deg * Math.PI) / 180;

const STEM_LENGTH = 0.3;
const YAWS = [-30, -15, 0, 15, 30] as const;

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
        shape: { kind: "extrude", outline: leafOutline(0.08, 0.045), depth: 0.008 },
        color: C.raw,
        position: [
          px + along[0] * 0.04 + width[0] * 0.02,
          py + along[1] * 0.04 + width[1] * 0.02,
          pz + along[2] * 0.04 + width[2] * 0.02,
        ],
        rotation: rotationFromAxes(along, width),
      });
    });
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

const MOUND_RADIUS = 0.075;
const MOUND_SQUASH = 0.28;

/** A low mound of chopped herbs with fourteen bold leaf flecks scattered over and around it. */
export function herbsChopped(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "sphere", radius: MOUND_RADIUS, widthSegments: 12, heightSegments: 8 },
      color: C.mound,
      scale: [1, MOUND_SQUASH, 1],
      position: [0, MOUND_RADIUS * MOUND_SQUASH, 0],
    },
  ];
  const flecks = pieces("scatter14", (i) => {
    const [x = 0, z = 0] = PIECE_LAYOUTS.scatter14[i] ?? [0, 0];
    const r = Math.hypot(x, z);
    const surface =
      r < MOUND_RADIUS
        ? MOUND_RADIUS * MOUND_SQUASH + MOUND_SQUASH * Math.sqrt(MOUND_RADIUS ** 2 - r ** 2)
        : 0.008;
    const tilt = rad(i % 2 === 0 ? 22 : -26);
    const fleck: PartSpec = {
      shape: { kind: "extrude", outline: leafOutline(0.075, 0.042, 4), depth: 0.007 },
      color: i % 3 === 0 ? C.stem : i % 2 === 0 ? C.raw : C.fleck,
      rotation: [-Math.PI / 2 + tilt, 0, 0],
    };
    return [{ ...fleck, position: [0, surface, 0] as const }];
  });
  return { parts: centred([...parts, ...flecks]), material: "matte", layer: "topping", pieces: 15 };
}
