import type { PartSpec } from "../geometry";
import type { ChefId } from "../keys";
import { CHEF_STYLES, PALETTE } from "../style/palette";
import type { Vec3 } from "../types";
import { CHEF_JOINTS, darken, onHead } from "./parts";

/**
 * Faces, in floor space, on the head's +z side. They come in two parts: the eyes, which make the eyes mesh (it blinks
 * by scaling y about the eye line, so only the eyes may be in it), and the rest of the face (mouth, smile, freckles,
 * glasses, cheeks), which is baked into the head geometry and does not squash when the chef blinks.
 */

const EYE_X = 0.08;
const EYE_Y = CHEF_JOINTS.eyes;
const MOUTH_Y = 0.805;

const sides = [1, -1] as const;

/** A part whose +z faces out of the head at (x, y), lifted `lift` along the surface normal. */
function onFace(
  x: number,
  y: number,
  lift: number,
  extraZ = 0,
): { position: Vec3; rotation: Vec3 } {
  const placed = onHead(x, y, lift);
  return { position: placed.position, rotation: [placed.rotation[0], placed.rotation[1], extraZ] };
}

function roundEyes(): PartSpec[] {
  return sides.flatMap((side): PartSpec[] => [
    {
      shape: { kind: "sphere", radius: 0.035, widthSegments: 10, heightSegments: 6 },
      color: PALETTE.ink,
      scale: [1, 1, 0.6],
      ...onFace(side * EYE_X, EYE_Y, -0.01),
    },
    {
      shape: { kind: "sphere", radius: 0.01, widthSegments: 6, heightSegments: 4 },
      color: PALETTE.white,
      scale: [1, 1, 0.6],
      ...onFace(side * EYE_X - 0.012, EYE_Y + 0.013, 0.006),
    },
  ]);
}

function sleepyEyes(): PartSpec[] {
  return sides.map((side): PartSpec => ({
    shape: { kind: "capsule", radius: 0.018, length: 0.04, capSegments: 3, radialSegments: 8 },
    color: PALETTE.ink,
    scale: [1, 1, 0.6],
    // Horizontal, the outer end drooping a little.
    ...onFace(side * EYE_X, EYE_Y - 0.005, -0.004, Math.PI / 2 - side * 0.14),
  }));
}

/** "∩" arcs: eyes closed in a smile. */
function happyClosedEyes(): PartSpec[] {
  return sides.map((side): PartSpec => ({
    shape: {
      kind: "torus",
      radius: 0.03,
      tube: 0.01,
      radialSegments: 6,
      tubularSegments: 10,
      arc: Math.PI,
    },
    color: PALETTE.ink,
    ...onFace(side * EYE_X, EYE_Y - 0.012, 0.002),
  }));
}

/** The eyes mesh's parts. Their centre line is CHEF_JOINTS.eyes. */
export function eyeParts(chefId: ChefId): PartSpec[] {
  switch (chefId) {
    case "basil":
      return sleepyEyes();
    case "peach":
      return happyClosedEyes();
    case "tomato":
    case "blueberry":
    case "mango":
    case "taro":
      return roundEyes();
  }
}

/** A small "U" smile. */
function mouth(): PartSpec {
  return {
    shape: {
      kind: "torus",
      radius: 0.035,
      tube: 0.01,
      radialSegments: 4,
      tubularSegments: 10,
      arc: Math.PI,
    },
    color: PALETTE.ink,
    ...onFace(0, MOUTH_Y + 0.02, 0.003, Math.PI),
  };
}

/** A big, wide "U" smile (0.65 as deep as it is wide) that follows the curve of the head. */
function bigSmile(): PartSpec[] {
  const radius = 0.07;
  const tube = 0.015;
  const top = 0.83;
  const points: Vec3[] = [];
  for (let i = 0; i <= 10; i += 1) {
    const angle = Math.PI * (i / 10);
    points.push(
      onHead(radius * Math.cos(angle), top - 0.65 * radius * Math.sin(angle), 0.006).position,
    );
  }
  const first = points[0] as Vec3;
  const last = points[points.length - 1] as Vec3;
  const cap = (position: Vec3): PartSpec => ({
    shape: { kind: "sphere", radius: tube, widthSegments: 8, heightSegments: 6 },
    color: PALETTE.ink,
    position,
  });
  return [
    {
      shape: { kind: "tube", points, radius: tube, tubularSegments: 20, radialSegments: 6 },
      color: PALETTE.ink,
    },
    cap(first),
    cap(last),
  ];
}

function freckles(color: number): PartSpec[] {
  const spots = [
    [0.125, 0.825],
    [0.152, 0.812],
    [0.13, 0.797],
  ] as const;
  return sides.flatMap((side) =>
    spots.map(([x, y]): PartSpec => ({
      shape: { kind: "sphere", radius: 0.01, widthSegments: 6, heightSegments: 5 },
      color,
      scale: [1, 1, 0.5],
      ...onFace(side * x, y, -0.002),
    })),
  );
}

function glasses(color: number): PartSpec[] {
  const rims = sides.map((side): PartSpec => ({
    shape: { kind: "torus", radius: 0.055, tube: 0.012, radialSegments: 4, tubularSegments: 14 },
    color,
    ...onFace(side * EYE_X, EYE_Y, 0.022),
  }));
  const temples = sides.map((side): PartSpec => ({
    shape: {
      kind: "tube",
      points: [0.13, 0.18, 0.215, 0.238].map(
        (x) => onHead(side * x, EYE_Y + 0.008, 0.012).position,
      ),
      radius: 0.008,
      tubularSegments: 8,
      radialSegments: 5,
    },
    color,
  }));
  return [
    ...rims,
    ...temples,
    {
      shape: { kind: "capsule", radius: 0.01, length: 0.035, capSegments: 2, radialSegments: 6 },
      color,
      ...onFace(0, EYE_Y + 0.008, 0.02, Math.PI / 2),
    },
  ];
}

function rosyCheeks(color: number): PartSpec[] {
  return sides.map((side): PartSpec => ({
    shape: { kind: "sphere", radius: 0.04, widthSegments: 8, heightSegments: 6 },
    color,
    scale: [1, 0.8, 0.3],
    ...onFace(side * 0.14, 0.81, -0.004),
  }));
}

/** Mouth and the other static face parts, baked into the head geometry. */
export function faceParts(chefId: ChefId): PartSpec[] {
  const { accent } = CHEF_STYLES[chefId];
  switch (chefId) {
    case "tomato":
    case "basil":
      return [mouth()];
    case "blueberry":
      return bigSmile();
    case "mango":
      return [mouth(), ...freckles(accent)];
    case "taro":
      return [mouth(), ...glasses(darken(accent, 0.4))];
    case "peach":
      return [mouth(), ...rosyCheeks(accent)];
  }
}
