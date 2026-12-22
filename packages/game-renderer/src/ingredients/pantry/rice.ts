import type { BufferGeometry } from "three";
import { buildShape, createPrng, deform, type GeometryCache, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred, placeGroup, rotationTo } from "../helpers";

const C = FOOD.rice;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * The sack's body (radius, height): a plump belly, a pinched neck at 0.3 to 0.32 and a flared, folded-back top. The
 * brief's plain jar profile read as a clay jar, so the neck and the flare are new.
 */
const SACK_PROFILE = [
  [0, 0],
  [0.12, 0.004],
  [0.155, 0.04],
  [0.17, 0.12],
  [0.16, 0.2],
  [0.125, 0.26],
  [0.07, 0.292],
  [0.045, 0.312],
  [0.045, 0.328],
  [0.075, 0.35],
  [0.115, 0.372],
] as const;
/** The profile is squeezed to 0.96 of its height so that, leaning, the sack stays under the 0.4 ingredient height cap. */
const SQUEEZE = 0.96;
const SACK = SACK_PROFILE.map(([r, y]) => [r, y * SQUEEZE] as const);
const NECK_Y = 0.31 * SQUEEZE;
const RIM_Y = 0.372 * SQUEEZE;

/**
 * Moves every vertex of a sphere piece along its radius by a random amount in [-amount, amount] and squashes it in y.
 * Vertices at the same place (the seam of the sphere) get the same push, so the surface stays closed.
 */
function lumpy(
  geometry: BufferGeometry,
  seed: number,
  amount: number,
  squash: number,
): BufferGeometry {
  const next = createPrng(seed);
  const pushes = new Map<string, number>();
  return deform(geometry, ([x, y, z]) => {
    const id = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let push = pushes.get(id);
    if (push === undefined) {
      push = (next() * 2 - 1) * amount;
      pushes.set(id, push);
    }
    const length = Math.hypot(x, y, z) || 1;
    const k = 1 + push / length;
    return [x * k, y * k * squash, z * k];
  });
}

/** The sack's body, soft and lumpy: the belly (below the neck) swells and sags in three slow waves. */
function sackBody(): BufferGeometry {
  return deform(
    buildShape({ kind: "lathe", points: SACK, segments: 20 }),
    ([x, y, z]): [number, number, number] => {
      const belly = Math.max(0, 1 - y / 0.26);
      const k = 1 + 0.05 * belly * Math.sin(3 * Math.atan2(z, x) + 14 * y);
      return [x * k, y, z * k];
    },
  );
}

/** The rolled rim of the mouth, a torus whose height and radius ripple six times round, like gathered cloth. */
function ruffledRim(): BufferGeometry {
  return deform(
    buildShape({
      kind: "torus",
      radius: 0.115,
      tube: 0.02,
      radialSegments: 6,
      tubularSegments: 36,
    }),
    ([x, y, z]): [number, number, number] => {
      // The torus lies in the xy plane; the ripple depends on the angle round its axis (z).
      const angle = Math.atan2(y, x);
      const k = 1 + 0.1 * Math.sin(6 * angle);
      return [x * k, y * k, z + 0.012 * Math.sin(6 * angle + 1)];
    },
  );
}

/**
 * A sack: a lumpy body with a pinched neck tied with a red band, a flared folded top with a rolled rim, grain showing
 * in the mouth, leaning 4 degrees. Height about 0.395, which is what sets it apart from the egg.
 */
export function riceSack(geometries: GeometryCache): LookBuild {
  const body = geometries.get("pantry:rice-sack-body", sackBody);
  const grain = geometries.get("pantry:rice-sack-grain", () =>
    lumpy(
      buildShape({
        kind: "sphere",
        radius: 0.1,
        widthSegments: 14,
        heightSegments: 5,
        thetaLength: Math.PI / 2,
      }),
      31,
      0.005,
      0.25,
    ),
  );
  const rim = geometries.get("pantry:rice-sack-rim", ruffledRim);
  const parts: PartSpec[] = [
    { shape: { kind: "geometry", geometry: body }, color: C.raw },
    {
      shape: { kind: "geometry", geometry: rim },
      color: C.rim,
      position: [0, RIM_Y, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
    {
      shape: { kind: "torus", radius: 0.075, tube: 0.014, radialSegments: 5, tubularSegments: 16 },
      color: C.band,
      position: [0, NECK_Y, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
    {
      shape: { kind: "geometry", geometry: grain },
      color: C.grain,
      position: [0, 0.368 * SQUEEZE, 0],
    },
  ];
  return {
    parts: centred(placeGroup(parts, [0, 0, rad(4)])),
    material: "matte",
    layer: "topping",
    pieces: 1,
  };
}

const MOUND_RADIUS = 0.145;
const MOUND_SQUASH = 0.5;
/** Three grain clumps on the crest: [x, z, radius]. */
const CLUMPS = [
  [0.035, 0.0, 0.034],
  [-0.025, 0.04, 0.03],
  [-0.03, -0.04, 0.028],
] as const;
/** Loose grains lying on the mound: how many, and the size of one. */
const GRAINS = { count: 18, radius: 0.0062, length: 0.017 } as const;

/**
 * Cooked rice: a flat glossy mound (upper half of a 0.145 sphere squashed to 0.5) with three clumps on the crest and
 * loose grains, a shade darker, all over it, so that it is not just a white dome like the boiled egg. Nothing green:
 * green means herbs or vegetables.
 */
export function riceMound(geometries: GeometryCache): LookBuild {
  const dome = geometries.get("pantry:rice-mound", () =>
    lumpy(
      buildShape({
        kind: "sphere",
        radius: MOUND_RADIUS,
        widthSegments: 20,
        heightSegments: 8,
        thetaLength: Math.PI / 2,
      }),
      32,
      0.006,
      MOUND_SQUASH,
    ),
  );
  const surface = (x: number, z: number): number =>
    MOUND_RADIUS * MOUND_SQUASH * Math.sqrt(Math.max(0, 1 - (x * x + z * z) / MOUND_RADIUS ** 2));
  const parts: PartSpec[] = [{ shape: { kind: "geometry", geometry: dome }, color: C.cooked }];
  for (const [x, z, radius] of CLUMPS) {
    parts.push({
      shape: { kind: "sphere", radius, widthSegments: 8, heightSegments: 6 },
      color: C.cooked,
      position: [x, surface(x, z) + 0.004, z],
      scale: [1, 0.75, 1],
    });
  }
  const next = createPrng(33);
  for (let i = 0; i < GRAINS.count; i += 1) {
    // Golden-angle steps spread the grains evenly without a pattern.
    const angle = i * 2.4 + next() * 0.4;
    const r = MOUND_RADIUS * (0.38 + 0.52 * Math.sqrt(i / GRAINS.count));
    const [x, z] = [r * Math.cos(angle), r * Math.sin(angle)];
    parts.push({
      shape: {
        kind: "capsule",
        radius: GRAINS.radius,
        length: GRAINS.length,
        capSegments: 1,
        radialSegments: 5,
      },
      color: C.cookedGrain,
      position: [x, surface(x, z) + 0.002, z],
      // Lying along the slope: across it, turned a little.
      rotation: rotationTo([-z + (next() - 0.5) * r, 0, x + (next() - 0.5) * r]),
    });
  }
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
