import { Color, Euler, Matrix4, SRGBColorSpace, Vector3, type BufferGeometry } from "three";
import { bakeParts, type PartSpec } from "../geometry";
import type { ChefId } from "../keys";
import { CHEF_STYLES, PALETTE } from "../style/palette";
import { DIMENSIONS } from "../style/proportions";
import type { ColorValue, Vec3 } from "../types";

/**
 * The chef's skeleton at rest, in floor space (the chef's feet at the origin, +y up, +z forward, +x the chef's left).
 * Every bone's origin is its joint; parts are modelled in floor space and moved into bone space when baked.
 *
 * Rotation signs (three.js, right-handed): for the arms and legs on both sides, a negative `rotation.x` swings the
 * limb forward (-90 degrees points an arm straight ahead); for the body and the head, a positive `rotation.x` tilts
 * the top forward.
 */
export const CHEF_JOINTS = {
  /** Body pivot (hips), on the centre line. */
  hips: 0.22,
  /** Head pivot (base of the neck), on the centre line. */
  neck: 0.62,
  shoulder: { x: 0.22, y: 0.56 },
  hip: { x: 0.09, y: 0.22 },
  /** Distance from the shoulder to the centre of the hand, along the arm. */
  armLength: 0.22,
  /** Where a carried item's bottom centre sits (the rig scales the item by DIMENSIONS.carryScale, not this bone). */
  carry: [0, DIMENSIONS.carryHeight, 0.54],
  /** Height of the eye line: the eyes mesh scales about it when blinking. */
  eyes: 0.88,
} as const;

/**
 * The arm is modelled hanging a little out from the body and a little forward, so it does not sink into the torso
 * and the hands read in front of the hips from above. This is baked into the arm geometry: the bone itself stays at
 * identity in the rest pose.
 */
export const ARM_SPLAY = { outward: (10 * Math.PI) / 180, forward: (6 * Math.PI) / 180 } as const;

const HEAD = { radius: 0.25, scaleY: 0.92, centreY: 0.86 } as const;
const TORSO = { radius: 0.22, straight: 0.06, centreY: 0.43 } as const;

/** sRGB lightness moved `amount` of the way to white. */
export function lighten(hex: ColorValue, amount: number): ColorValue {
  const hsl = { h: 0, s: 0, l: 0 };
  const c = new Color(hex);
  c.getHSL(hsl, SRGBColorSpace);
  return c.setHSL(hsl.h, hsl.s, hsl.l + (1 - hsl.l) * amount, SRGBColorSpace).getHex();
}

/** sRGB lightness reduced by `amount` (0.4 = 40% darker). */
export function darken(hex: ColorValue, amount: number): ColorValue {
  const hsl = { h: 0, s: 0, l: 0 };
  const c = new Color(hex);
  c.getHSL(hsl, SRGBColorSpace);
  return c.setHSL(hsl.h, hsl.s, hsl.l * (1 - amount), SRGBColorSpace).getHex();
}

/** Bakes parts modelled in floor space into the space of a bone whose joint is at `origin`. */
export function bakeInBoneSpace(parts: readonly PartSpec[], origin: Vec3): BufferGeometry {
  const g = bakeParts(parts);
  g.translate(-origin[0], -origin[1], -origin[2]);
  return g;
}

/**
 * A point on the head's surface (an ellipsoid) seen from the front, lifted `lift` along the surface normal, and the
 * rotation that turns a part's +z towards that normal. For eyes, mouths and other face parts.
 */
export function onHead(x: number, y: number, lift: number): { position: Vec3; rotation: Vec3 } {
  const a = HEAD.radius;
  const b = HEAD.radius * HEAD.scaleY;
  const dy = y - HEAD.centreY;
  const inside = 1 - (x / a) ** 2 - (dy / b) ** 2;
  const z = a * Math.sqrt(Math.max(inside, 0));
  const normal = new Vector3(x / (a * a), dy / (b * b), z / (a * a)).normalize();
  return {
    position: [x + normal.x * lift, y + normal.y * lift, z + normal.z * lift],
    rotation: [Math.atan2(-normal.y, normal.z), Math.asin(normal.x), 0],
  };
}

/** Radius of the torso capsule at height y (floor space), 0 outside it. */
export function torsoRadiusAt(y: number): number {
  const { radius, straight, centreY } = TORSO;
  const half = straight / 2;
  const off = Math.max(Math.abs(y - centreY) - half, 0);
  return off >= radius ? 0 : Math.sqrt(radius * radius - off * off);
}

/** Torso, apron, bib, pocket and buttons, in floor space. */
export function torsoParts(chefId: ChefId): PartSpec[] {
  const style = CHEF_STYLES[chefId];
  const buttons = [0.62, 0.56].map((y): PartSpec => {
    const r = torsoRadiusAt(y);
    const x = 0.13;
    const z = Math.sqrt(Math.max(r * r - x * x, 0));
    return {
      shape: { kind: "sphere", radius: 0.015, widthSegments: 6, heightSegments: 4 },
      color: style.accent,
      position: [x, y, z + 0.004],
    };
  });
  return [
    {
      shape: {
        kind: "capsule",
        radius: TORSO.radius,
        length: TORSO.straight,
        capSegments: 4,
        radialSegments: 16,
      },
      color: style.uniform,
      position: [0, TORSO.centreY, 0],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.228,
        radiusBottom: 0.228,
        height: 0.3,
        radialSegments: 12,
        openEnded: true,
        thetaStart: (-70 * Math.PI) / 180,
        thetaLength: (140 * Math.PI) / 180,
      },
      color: PALETTE.white,
      position: [0, 0.39, 0],
    },
    {
      shape: { kind: "roundedBox", size: [0.18, 0.14, 0.02], radius: 0.008, segments: 1 },
      color: PALETTE.white,
      position: [0, 0.6, 0.2],
    },
    {
      shape: { kind: "roundedBox", size: [0.1, 0.06, 0.015], radius: 0.006, segments: 1 },
      color: PALETTE.cream,
      position: [0, 0.34, 0.235],
    },
    ...buttons,
  ];
}

/** Hair colour: every chef has the same dark-brown bob under the hat. */
export const HAIR_COLOR = darken(PALETTE.woodDark, 0.15);

/** Paint over the top of the head, e.g. a bandana covering the crown, from `fromY` (floor space) up. */
export interface CrownPaint {
  readonly color: ColorValue;
  readonly fromY: number;
}

const HEAD_SPHERE = { widthSegments: 20, heightSegments: 12 } as const;

/**
 * Where the head sphere shows hair rather than skin, from the direction of a point seen from the head's centre
 * (each axis divided by the head's radius on it): everything but the face oval in front and the jaw underneath.
 */
function isHair(dx: number, dy: number, dz: number): boolean {
  const face = dz > 0.3 && dy < 0.55;
  const jaw = dy < -0.35;
  return !face && !jaw && Math.abs(dx) <= 1;
}

/**
 * The head in head space (origin at the neck): sphere and ears, then `extra` parts (face, hat), all modelled in floor
 * space. The sphere's triangles are painted whole (so the hairline is crisp) as hair, crown or skin.
 */
export function headGeometry(
  chefId: ChefId,
  extra: readonly PartSpec[],
  crown: CrownPaint | null,
): BufferGeometry {
  const { skin } = CHEF_STYLES[chefId];
  const ear = (x: number): PartSpec => ({
    shape: { kind: "sphere", radius: 0.05, widthSegments: 8, heightSegments: 6 },
    color: skin,
    position: [x, 0.85, 0],
  });
  const sphere: PartSpec = {
    shape: { kind: "sphere", radius: HEAD.radius, ...HEAD_SPHERE },
    color: skin,
    position: [0, HEAD.centreY, 0],
    scale: [1, HEAD.scaleY, 1],
  };
  const sphereVertices = bakeParts([sphere]).getAttribute("position").count;
  const g = bakeParts([sphere, ear(HEAD.radius - 0.01), ear(-(HEAD.radius - 0.01)), ...extra]);

  const pos = g.getAttribute("position");
  const colors = g.getAttribute("color");
  const hair = new Color(HAIR_COLOR);
  const top = crown ? new Color(crown.color) : null;
  const b = HEAD.radius * HEAD.scaleY;
  for (let t = 0; t < sphereVertices; t += 3) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < 3; k += 1) {
      x += pos.getX(t + k) / 3;
      y += pos.getY(t + k) / 3;
      z += pos.getZ(t + k) / 3;
    }
    const paint =
      top && crown && y >= crown.fromY
        ? top
        : isHair(x / HEAD.radius, (y - HEAD.centreY) / b, z / HEAD.radius)
          ? hair
          : null;
    if (paint === null) continue;
    for (let k = 0; k < 3; k += 1) colors.setXYZ(t + k, paint.r, paint.g, paint.b);
  }
  colors.needsUpdate = true;
  g.translate(0, -CHEF_JOINTS.neck, 0);
  return g;
}

/** +1 for the chef's left arm (+x), -1 for the right. */
export type Side = 1 | -1;

function armRotation(side: Side): Matrix4 {
  return new Matrix4().makeRotationFromEuler(
    new Euler(-ARM_SPLAY.forward, 0, side * ARM_SPLAY.outward, "XYZ"),
  );
}

/** The hand bone's position in arm space: the hanging arm's end, splay included. */
export function handOffset(side: Side): Vec3 {
  const v = new Vector3(0, -CHEF_JOINTS.armLength, 0).applyMatrix4(armRotation(side));
  return [v.x, v.y, v.z];
}

/** Arm in arm space (origin at the shoulder): skin arm, uniform sleeve on the upper 60%, hand; splay baked in. */
export function armGeometry(chefId: ChefId, side: Side): BufferGeometry {
  const style = CHEF_STYLES[chefId];
  const armRadius = 0.055;
  const armStraight = 0.12;
  const armTotal = armStraight + 2 * armRadius;
  const sleeveRadius = 0.063;
  // The sleeve covers the arm from inside the shoulder to 60% of the arm's length.
  const sleeveTop = sleeveRadius * 0.6;
  const sleeveBottom = -armTotal * 0.6;
  const sleeveStraight = sleeveTop - sleeveBottom - 2 * sleeveRadius;
  const g = bakeParts([
    {
      shape: {
        kind: "capsule",
        radius: armRadius,
        length: armStraight,
        capSegments: 2,
        radialSegments: 6,
      },
      color: style.skin,
      position: [0, -armTotal / 2, 0],
    },
    {
      shape: {
        kind: "capsule",
        radius: sleeveRadius,
        length: Math.max(sleeveStraight, 0.001),
        capSegments: 2,
        radialSegments: 8,
      },
      color: style.uniform,
      position: [0, (sleeveTop + sleeveBottom) / 2, 0],
    },
    {
      shape: { kind: "sphere", radius: 0.07, widthSegments: 8, heightSegments: 6 },
      color: style.skin,
      position: [0, -CHEF_JOINTS.armLength, 0],
    },
  ]);
  g.applyMatrix4(armRotation(side));
  return g;
}

/** One leg in leg space (origin at the hip): trouser capsule and shoe. The same for both legs and every chef. */
export function legGeometry(): BufferGeometry {
  const hipY = CHEF_JOINTS.hip.y;
  return bakeInBoneSpace(
    [
      {
        shape: { kind: "capsule", radius: 0.065, length: 0.08, capSegments: 2, radialSegments: 8 },
        color: lighten(PALETTE.ink, 0.2),
        position: [0, 0.145, 0],
      },
      {
        shape: { kind: "roundedBox", size: [0.11, 0.07, 0.16], radius: 0.03, segments: 1 },
        color: PALETTE.ink,
        position: [0, 0.035, 0.02],
      },
    ],
    [0, hipY, 0],
  );
}

/** The flat ground ring in one colour, in root space. */
export function ringGeometry(color: ColorValue): BufferGeometry {
  return bakeParts([
    {
      shape: { kind: "torus", radius: 0.38, tube: 0.025, radialSegments: 3, tubularSegments: 36 },
      color,
      rotation: [Math.PI / 2, 0, 0],
      scale: [1, 1, 0.4],
      position: [0, 0.01, 0],
    },
  ]);
}

export type ChefTool = "knife" | "ladle" | "brush";

/** Tools are 1.4 times their modelled size, so they read at game scale. */
export const TOOL_SCALE = 1.4;

/**
 * Each tool's long axis in hand space: down the fist (-y), tilted 20 degrees towards +z. When the arm pitches forward
 * (negative rotation.x) the tool points ahead and down: a knife's edge and a ladle's bowl face down.
 */
export const TOOL_DIRECTION: Vec3 = [
  0,
  -Math.cos((20 * Math.PI) / 180),
  Math.sin((20 * Math.PI) / 180),
];

/** A tool in hand space (origin at the centre of the fist), scaled and laid along TOOL_DIRECTION. */
export function toolGeometry(tool: ChefTool): BufferGeometry {
  const g = bakeParts(toolParts(tool));
  // The parts are modelled with the handle along +z and the working side down (-y); turning +z onto
  // TOOL_DIRECTION is a rotation of 70 degrees about x, which turns the working side backwards-down.
  const tilt = Math.atan2(-TOOL_DIRECTION[1], TOOL_DIRECTION[2]);
  g.applyMatrix4(
    new Matrix4()
      .makeRotationX(tilt)
      .multiply(new Matrix4().makeScale(TOOL_SCALE, TOOL_SCALE, TOOL_SCALE)),
  );
  return g;
}

/** Tools as modelled, before scaling and laying: the handle along +z from the fist, the working side down (-y). */
function toolParts(tool: ChefTool): PartSpec[] {
  switch (tool) {
    case "knife":
      return [
        {
          shape: {
            kind: "cylinder",
            radiusTop: 0.017,
            radiusBottom: 0.017,
            height: 0.1,
            radialSegments: 8,
          },
          color: PALETTE.woodDark,
          rotation: [Math.PI / 2, 0, 0],
          position: [0, 0, 0.015],
        },
        {
          shape: {
            kind: "extrude",
            outline: [
              [0, 0],
              [0.13, 0],
              [0.175, 0.012],
              [0.2, 0.05],
              [0, 0.05],
            ],
            depth: 0.008,
          },
          color: PALETTE.steel,
          rotation: [0, -Math.PI / 2, 0],
          position: [0.004, -0.032, 0.06],
        },
      ];
    case "ladle":
      return [
        {
          shape: {
            kind: "tube",
            points: [
              [0, 0, -0.04],
              [0, 0, 0.08],
              [0, -0.015, 0.15],
              [0, -0.06, 0.19],
            ],
            radius: 0.011,
            tubularSegments: 10,
            radialSegments: 5,
          },
          color: PALETTE.steel,
        },
        {
          shape: {
            kind: "lathe",
            points: [
              [0.001, -0.042],
              [0.03, -0.036],
              [0.048, -0.016],
              [0.054, 0.002],
              [0.048, 0.004],
              [0.042, -0.012],
              [0.026, -0.028],
              [0.001, -0.033],
            ],
            segments: 10,
          },
          color: PALETTE.steel,
          position: [0, -0.07, 0.215],
        },
      ];
    case "brush":
      return [
        {
          shape: { kind: "roundedBox", size: [0.032, 0.032, 0.12], radius: 0.012, segments: 1 },
          color: PALETTE.wood,
          position: [0, 0, 0.03],
        },
        {
          shape: {
            kind: "cylinder",
            radiusTop: 0.048,
            radiusBottom: 0.048,
            height: 0.024,
            radialSegments: 10,
          },
          color: PALETTE.wood,
          position: [0, -0.006, 0.13],
        },
        {
          shape: {
            kind: "cylinder",
            radiusTop: 0.044,
            radiusBottom: 0.04,
            height: 0.034,
            radialSegments: 10,
          },
          color: PALETTE.cream,
          position: [0, -0.034, 0.13],
        },
      ];
  }
}
