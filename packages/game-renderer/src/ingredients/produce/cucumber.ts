import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import { pieces } from "../common";
import type { LookBuild } from "../common";
import { ring, skin } from "../skin";
import { centred, placeGroup } from "./shared";

const C = FOOD.cucumber;
const rad = (deg: number): number => (deg * Math.PI) / 180;

const RADIUS = 0.08;
const LENGTH = 0.385;
/** How far each end turns off the middle. */
const BEND = rad(12);
/** The knife goes through at a slant, so that the cut end looks up at the camera and not only to the side. */
const SLANT = Math.tan(rad(48));
/** Share of the full radius along the body, from the cut end to the stalk. */
const GIRTH = [
  [0, 0.93],
  [0.14, 1],
  [0.3, 1.02],
  [0.46, 1],
  [0.62, 0.96],
  [0.75, 0.88],
  [0.86, 0.74],
  [0.94, 0.54],
  [0.985, 0.32],
  [1, 0.17],
] as const;
const STRIPES = 5;
/** Half the width of a stripe in degrees: widest in the middle of the cucumber, pointed towards the stalk. */
const stripeAt = (u: number): number => 15 * Math.min(1, 0.72 + u, 1.9 * (1 - u) + 0.12);

/** The bent middle line at a fraction of the length, and the way it runs there. */
function spine(u: number): { at: Vec3; along: Vec3 } {
  const bend = BEND * (2 * u - 1);
  const r = LENGTH / 2 / BEND;
  return {
    at: [r * Math.sin(bend), RADIUS, r * (1 - Math.cos(bend))],
    along: [Math.cos(bend), 0, Math.sin(bend)],
  };
}

/** Whole cucumber: a gently bent body along x with five pale stripes, its -x end cut open, a short stalk at the other. */
export function cucumberRaw(): LookBuild {
  const body = GIRTH.map(([u, girth]) => {
    const { at, along } = spine(u);
    const radius = RADIUS * girth;
    const half = stripeAt(u);
    const gap = (360 / STRIPES - 2 * half) / 3;
    const angles = Array.from({ length: STRIPES }, (_, k) =>
      [-half, half, half + gap, half + 2 * gap].map((deg) => rad((360 / STRIPES) * k + 12 + deg)),
    ).flat();
    // The slant moves the upper side along, less and less towards the stalk.
    return ring(at, along, [0, 1, 0], radius, angles).map((p): Vec3 => {
      const shift = (p[1] - at[1]) * SLANT * (1 - u) ** 2;
      return [p[0] + along[0] * shift, p[1], p[2] + along[2] * shift];
    });
  });
  const rim = body[0] ?? [];
  const middle = [0, 1, 2].map(
    (k) => rim.reduce((sum, p) => sum + (p[k] ?? 0), 0) / rim.length,
  ) as unknown as Vec3;
  const inner = (share: number): Vec3[] =>
    rim.map((p) =>
      p.map((v, k) => (middle[k] ?? 0) + (v - (middle[k] ?? 0)) * share),
    ) as unknown as Vec3[];
  const end = spine(1);
  const stalk = (length: number, lift: number): Vec3 => [
    end.at[0] + end.along[0] * length,
    end.at[1] + lift,
    end.at[2] + end.along[2] * length,
  ];
  const parts: PartSpec[] = [
    ...skin(body, (row, column) => (column % 4 === 0 && row < GIRTH.length - 2 ? C.stripe : C.raw)),
    ...skin([0, 0.5, 0.7, 1].map(inner), (row) => (row === 1 ? C.cutRing : C.cut)),
    {
      shape: {
        kind: "tube",
        points: [stalk(-0.01, 0), stalk(0.018, 0.004), stalk(0.042, 0.016)],
        radius: 0.012,
        radiusEnd: 0.016,
        tubularSegments: 3,
        radialSegments: 7,
      },
      color: C.stem,
    },
  ];
  return {
    parts: centred(placeGroup(parts, [0, rad(16), 0])),
    material: "matte",
    layer: "topping",
    pieces: 1,
  };
}

const TILTS = [8, 16, 12, 20, 10, 14] as const;

/** Six leaning slices on fan6: dark rim, pale flesh faces, a ring of seeds. */
export function cucumberSlices(): LookBuild {
  const parts = pieces("fan6", (i) => {
    const tilt = rad(TILTS[i % TILTS.length] ?? 12);
    const slice: PartSpec[] = [
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.075,
          radiusBottom: 0.075,
          height: 0.03,
          radialSegments: 16,
        },
        color: C.raw,
        capColor: C.flesh,
        position: [0, 0.015, 0],
      },
      {
        shape: {
          kind: "torus",
          radius: 0.035,
          tube: 0.006,
          radialSegments: 4,
          tubularSegments: 14,
        },
        color: C.seeds,
        position: [0, 0.032, 0],
        rotation: [Math.PI / 2, 0, 0],
      },
    ];
    return placeGroup(slice, [tilt, 0, 0], [0, 0.075 * Math.sin(tilt) + i * 0.003, 0]);
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 6 };
}
