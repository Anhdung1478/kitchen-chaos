import { Euler, Matrix4 } from "three";
import type { PartSpec } from "../geometry";
import type { ChefId } from "../keys";
import { CHEF_STYLES } from "../style/palette";
import type { Vec3 } from "../types";
import { HAIR_COLOR, lighten, type CrownPaint } from "./parts";

/** Every hat's top stays at or below this height (floor space). */
export const HAT_MAX_Y = 1.38;

const DEG = Math.PI / 180;

/** XYZ Euler angles of the product of rotations, applied right to left (the last one first). */
function eulerOf(...rotations: readonly Matrix4[]): Vec3 {
  const m = new Matrix4();
  for (const r of rotations) m.multiply(r);
  const e = new Euler().setFromRotationMatrix(m, "XYZ");
  return [e.x, e.y, e.z];
}
const rx = (a: number): Matrix4 => new Matrix4().makeRotationX(a);
const ry = (a: number): Matrix4 => new Matrix4().makeRotationY(a);

const puff = (radius: number, position: Vec3, color: number, squash = 1): PartSpec => ({
  shape: {
    kind: "sphere",
    radius,
    widthSegments: radius < 0.05 ? 8 : 10,
    heightSegments: radius < 0.05 ? 6 : 8,
  },
  color,
  position,
  scale: [1, squash, 1],
});

/** A ring around the head, lying flat at height y. */
const band = (radius: number, tube: number, y: number, color: number): PartSpec => ({
  shape: { kind: "torus", radius, tube, radialSegments: 5, tubularSegments: 24 },
  color,
  rotation: [Math.PI / 2, 0, 0],
  position: [0, y, 0],
});

/** A pointed ellipse (almond), long axis along +y from 0 to `length`. */
function almond(length: number, width: number, steps = 8): [number, number][] {
  const side: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    side.push([(width / 2) * Math.sin(Math.PI * t), length * t]);
  }
  const back = side
    .slice(1, -1)
    .reverse()
    .map(([x, y]): [number, number] => [-x, y]);
  return [...side, ...back];
}

function tomato(color: number): PartSpec[] {
  return [
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.16,
        radiusBottom: 0.16,
        height: 0.2,
        radialSegments: 16,
      },
      color,
      position: [0, 1.12, 0],
    },
    ...(
      [
        [0.06, 0.06],
        [-0.06, 0.06],
        [0.06, -0.06],
        [-0.06, -0.06],
      ] as const
    ).map(([x, z]) => puff(0.12, [x, 1.24, z], color)),
  ];
}

function basil(color: number): PartSpec[] {
  return [
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.2,
        radiusBottom: 0.2,
        height: 0.06,
        radialSegments: 18,
      },
      color,
      position: [0, 1.0, 0],
    },
    ...[0, 90, 180, 270].map((deg) =>
      puff(
        0.1,
        [0.09 * Math.sin(deg * DEG + Math.PI / 4), 1.12, 0.09 * Math.cos(deg * DEG + Math.PI / 4)],
        color,
        0.7,
      ),
    ),
    puff(0.1, [0, 1.13, 0], color, 0.7),
  ];
}

function blueberry(crown: number): PartSpec[] {
  // The band, knot and tails are lighter than the crown, so the knot and tails read against it from above.
  const color = lighten(crown, 0.35);
  const tail = (side: 1 | -1): PartSpec => ({
    shape: {
      kind: "extrude",
      outline: [
        [0, 0.024],
        [0, -0.024],
        [0.1, -0.006],
        [0.1, 0.02],
      ],
      depth: 0.012,
    },
    color,
    rotation: eulerOf(ry(side * 14 * DEG), rx(-55 * DEG), ry(Math.PI / 2)),
    position: [side * 0.025, 0.975, -0.275],
  });
  return [
    band(0.245, 0.035, 0.98, color),
    puff(0.04, [0.028, 0.985, -0.27], color),
    puff(0.04, [-0.028, 0.985, -0.27], color),
    tail(1),
    tail(-1),
  ];
}

function mango(color: number): PartSpec[] {
  const tilt = 15 * DEG;
  // The nub sits on top of the tilted beret.
  const top: Vec3 = [-Math.sin(tilt) * 0.072, 1.06 + Math.cos(tilt) * 0.072, 0];
  return [
    {
      shape: { kind: "sphere", radius: 0.24, widthSegments: 20, heightSegments: 8 },
      color,
      scale: [1, 0.3, 1],
      rotation: [0, 0, tilt],
      position: [0, 1.06, 0],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.02,
        radiusBottom: 0.02,
        height: 0.04,
        radialSegments: 8,
      },
      color,
      rotation: [0, 0, tilt],
      position: [top[0] - Math.sin(tilt) * 0.015, top[1] + 0.01, top[2]],
    },
  ];
}

function taro(color: number, leaf: number): PartSpec[] {
  return [
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.14,
        radiusBottom: 0.14,
        height: 0.24,
        radialSegments: 16,
      },
      color,
      position: [0, 1.14, 0],
    },
    ...[0, 120, 240].map((deg) =>
      puff(0.1, [0.05 * Math.sin(deg * DEG), 1.26, 0.05 * Math.cos(deg * DEG)], color),
    ),
    {
      shape: { kind: "extrude", outline: almond(0.14 * 1.3, 0.07 * 1.3), depth: 0.01 },
      color: leaf,
      // Up, leaning 30 degrees out towards the front-left (+z, +x).
      rotation: eulerOf(ry(45 * DEG), rx(30 * DEG)),
      position: [0.085, 1.17, 0.085],
    },
  ];
}

function peach(color: number): PartSpec[] {
  const lobe = (z: number): PartSpec => ({
    shape: { kind: "sphere", radius: 0.055, widthSegments: 10, heightSegments: 6 },
    color,
    scale: [0.45, 0.75, 1],
    rotation: [z > 0 ? -0.35 : 0.35, 0, 0],
    position: [-0.272, 0.975, z],
  });
  return [
    band(0.25, 0.035, 0.95, color),
    // A hair bun on top, so the band does not read as a pot rim from above.
    {
      shape: { kind: "sphere", radius: 0.08, widthSegments: 12, heightSegments: 8 },
      color: HAIR_COLOR,
      position: [0, 1.105, -0.035],
    },
    lobe(0.055),
    lobe(-0.055),
    puff(0.028, [-0.28, 0.968, 0], color),
  ];
}

/** The chef's hat (or bandana, beret, headband), in floor space. */
export function hatParts(chefId: ChefId): PartSpec[] {
  const style = CHEF_STYLES[chefId];
  switch (chefId) {
    case "tomato":
      return tomato(style.hat);
    case "basil":
      return basil(style.hat);
    case "blueberry":
      return blueberry(style.hat);
    case "mango":
      return mango(style.hat);
    case "taro":
      return taro(style.hat, style.accent);
    case "peach":
      return peach(style.hat);
  }
}

/** The part of the head a hat paints over: the bandana covers blueberry's crown above the band. */
export function hatCrown(chefId: ChefId): CrownPaint | null {
  return chefId === "blueberry" ? { color: CHEF_STYLES.blueberry.hat, fromY: 0.975 } : null;
}
