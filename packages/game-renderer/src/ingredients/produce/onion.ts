import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import { pieces } from "../common";
import type { LookBuild } from "../common";
import { ring, skin } from "../skin";
import { centred, placeGroup } from "./shared";

const C = FOOD.onion;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** The bulb, radius and height: 0.3 wide, 0.255 high, widest a little under the middle, drawn in towards the neck. */
const BULB = [
  [0, 0],
  [0.05, 0.004],
  [0.089, 0.02],
  [0.121, 0.047],
  [0.142, 0.081],
  [0.15, 0.118],
  [0.143, 0.154],
  [0.124, 0.186],
  [0.096, 0.211],
  [0.066, 0.23],
  [0.034, 0.255],
] as const;
const LINES = 8;
/** Half the width of a line in degrees. */
const LINE = 3.2;
const UP: Vec3 = [0, 1, 0];

/** Whole red onion, leaning back so that its neck shows from above: a round bulb with lines, a paper neck, a root tuft. */
export function onionRaw(): LookBuild {
  const period = 360 / LINES;
  const round = Array.from({ length: LINES }, (_, k) =>
    [-LINE, LINE, period / 4, period / 2, (3 * period) / 4].map((deg) => rad(period * k + deg)),
  ).flat();
  const bulb = skin(
    BULB.map(([r, y]) => ring([0, y, 0], UP, [1, 0, 0], r, round)),
    (_row, column) => (column % 5 === 0 ? C.line : C.raw),
  ).map((part): PartSpec =>
    part.color === C.raw ? { ...part, gradient: { axis: "y", from: C.raw, to: C.crown } } : part,
  );
  // The paper: a collar with a point between every two lines, then the dry leaves twisted to a tip.
  const folds = Array.from({ length: 2 * LINES }, (_, k) => rad((period / 2) * k));
  const collar = ring([0, 0, 0], UP, [1, 0, 0], 1, folds).map(([x, , z], k): Vec3 => {
    const [r, y] = k % 2 === 0 ? [0.062, 0.238] : [0.098, 0.212];
    return [x * r, y, z * r];
  });
  const neck = skin(
    [
      collar,
      ring(
        [0, 0.262, 0],
        UP,
        [1, 0, 0],
        0.034,
        folds.map((a) => a + 0.1),
      ),
      ring(
        [0.002, 0.29, 0],
        UP,
        [1, 0, 0],
        0.024,
        folds.map((a) => a + 0.3),
      ),
      ring(
        [0.008, 0.316, 0],
        UP,
        [1, 0, 0],
        0.017,
        folds.map((a) => a + 0.5),
      ),
      ring([0.018, 0.34, 0], UP, [1, 0, 0], 0, folds),
    ],
    (row, column) => (row > 0 && column % 4 === 0 ? C.neckFold : C.neck),
  );
  const roots = Array.from({ length: 7 }, (_, i): PartSpec => {
    const a = rad((360 / 7) * i + 15);
    const out = i % 2 === 0 ? 0.034 : 0.022;
    return {
      shape: {
        kind: "tube",
        points: [
          [0.008 * Math.cos(a), 0.006, 0.008 * Math.sin(a)],
          [0.02 * Math.cos(a), -0.012, 0.02 * Math.sin(a)],
          [out * Math.cos(a), -0.026, out * Math.sin(a)],
        ],
        radius: 0.006,
        radiusEnd: 0.003,
        tubularSegments: 2,
        radialSegments: 4,
      },
      color: C.root,
    };
  });
  return {
    parts: centred(placeGroup([...bulb, ...neck, ...roots], [rad(-30), 0, rad(-16)])),
    material: "matte",
    layer: "topping",
    pieces: 1,
  };
}

const ARC_RADII = [0.07, 0.078, 0.086, 0.094, 0.102, 0.11] as const;
const TUBE = 0.018;
/** A half ring lying flat, built as two half tubes so the outer half can be purple and the inner half pale. */
function halfRing(radius: number): PartSpec[] {
  const half = (from: number, to: number): [number, number][] =>
    Array.from({ length: 5 }, (_, k) => {
      const a = rad(from + ((to - from) * k) / 4);
      return [radius + TUBE * Math.cos(a), TUBE * Math.sin(a)];
    });
  return [
    {
      shape: { kind: "lathe", points: half(-90, 90), segments: 8, phiLength: Math.PI },
      color: C.raw,
    },
    {
      shape: { kind: "lathe", points: half(90, 270), segments: 8, phiLength: Math.PI },
      color: C.flesh,
    },
  ];
}

/** Six half-ring arcs and four dice, on fan6 (the dice sit in the hollow of four of the arcs). */
export function onionChopped(): LookBuild {
  const arcs = pieces("fan6", (i) => {
    const ring = halfRing(ARC_RADII[i % ARC_RADII.length] ?? 0.09);
    return ring.map((part) => ({ ...part, position: [0, TUBE + i * 0.003, 0] as const }));
  });
  const dice = pieces("fan6", (i) =>
    [1, 2, 3, 4].includes(i)
      ? [
          {
            shape: { kind: "roundedBox", size: [0.04, 0.04, 0.04], radius: 0.01 },
            color: C.flesh,
            position: [0, 0.02, 0.03],
          } satisfies PartSpec,
        ]
      : [],
  );
  return { parts: centred([...arcs, ...dice]), material: "matte", layer: "topping", pieces: 10 };
}
