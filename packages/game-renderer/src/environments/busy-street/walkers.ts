import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { WalkerLook } from "../../keys.js";
import type { ModelContext } from "../../registry.js";
import type { ColorValue } from "../../types.js";
import { meshOf, withMeta } from "./model.js";
import { COLORS } from "./palette.js";
import { ball, bar, block, slab, tube, wire } from "./shapes.js";

/*
 * The people who walk through the kitchen. They face +z and stand on y 0. Each has three meshes: the body, and two of
 * limbs that swing against each other, a leg with the arm of the other side (and what that hand carries).
 */

/** Tiles walked in two steps, after which the walk repeats: she trips along in her long dress, he strides. */
export const STRIDE: Readonly<Record<WalkerLook, number>> = {
  shopper: 0.72,
  porter: 0.88,
  tourist: 1,
};
const HIP = { x: 0.09, y: 0.36 } as const;
const SHOULDER = { x: 0.2, y: 0.72 } as const;
const LIFT = 0.035;
const BOB = 0.03;
const TWIST = 0.12;

interface Look {
  readonly body: () => PartSpec[];
  /** The limbs of the left leg (x > 0) or the right one: side is 1 or -1. */
  readonly limbs: (side: 1 | -1) => PartSpec[];
  /** The limbs are legs only, each the other one moved aside: both are drawn from the left one's geometry. */
  readonly alike?: true;
}

/** A leg from the hip to the ground, in a shoe that points forward. */
function leg(side: number, trouser: ColorValue, shin: ColorValue, shoe: ColorValue): PartSpec[] {
  const x = side * HIP.x;
  return [
    tube([0.075, 0.062], 0.2, [x, HIP.y - 0.08, 0], trouser, [0, 0, 0], 8),
    tube([0.05, 0.042], 0.18, [x, 0.13, 0], shin, [0, 0, 0], 8),
    ball(1, [x, 0.036, 0.035], shoe, [0.054, 0.036, 0.105], [7, 4]),
  ];
}

/** An arm that hangs from the shoulder, a little away from the body. */
function arm(side: number, sleeve: ColorValue, skin: ColorValue): PartSpec[] {
  const out = side * 0.07;
  return [
    bar(
      [side * SHOULDER.x, SHOULDER.y, 0],
      [side * SHOULDER.x + out * 0.55, 0.57, 0.01],
      0.052,
      sleeve,
      7,
    ),
    bar(
      [side * SHOULDER.x + out * 0.5, 0.58, 0.01],
      [side * SHOULDER.x + out, 0.44, 0.03],
      0.038,
      skin,
      6,
    ),
    ball(0.05, [side * SHOULDER.x + out, 0.42, 0.03], skin, 1, [6, 4]),
  ];
}

const HEAD = { y: 0.96, radius: 0.19 } as const;

/** A head with eyes and a nose, so that everybody can see where the walker is going. */
function head(skin: ColorValue, dz = 0): PartSpec[] {
  const { y, radius } = HEAD;
  return [
    tube(0.06, 0.1, [0, 0.77, dz], skin, [0, 0, 0], 8),
    ball(radius, [0, y, dz], skin, [1, 0.95, 0.98], [12, 8]),
    ball(0.03, [0, y - 0.03, dz + radius], skin, 1, [5, 4]),
    ...[-1, 1].map((side) =>
      ball(0.026, [side * 0.075, y + 0.015, dz + 0.17], COLORS.eye, [0.8, 1.1, 0.6], [5, 4]),
    ),
  ];
}

/** A lady in a wide dress with a full bag in each hand. */
const SHOPPER: Look = {
  body: () => [
    {
      shape: {
        kind: "lathe",
        points: [
          [0.235, 0.25],
          [0.215, 0.34],
          [0.17, 0.46],
          [0.125, 0.58],
        ],
        segments: 14,
      },
      color: COLORS.shopperDress,
    },
    {
      shape: {
        kind: "lathe",
        points: [
          [0, 0.24],
          [0.242, 0.235],
          [0.236, 0.275],
        ],
        segments: 14,
      },
      color: COLORS.shopperHem,
    },
    ball(0.16, [0, 0.67, 0], COLORS.shopperTop, [1.12, 0.9, 0.85], [10, 6]),
    tube([0.132, 0.137], 0.05, [0, 0.57, 0], COLORS.shopperHem, [0, 0, 0], 12),
    ...head(COLORS.skinLight),
    // Hair round the back and over the top, and a bun high on it.
    ball(0.206, [0, 0.985, -0.028], COLORS.shopperHair, [1, 0.94, 0.94], [12, 6]),
    ball(0.095, [0, 1.17, -0.07], COLORS.shopperHair, 1, [8, 5]),
    {
      shape: { kind: "torus", radius: 0.066, tube: 0.022, radialSegments: 4, tubularSegments: 8 },
      color: COLORS.bagTeal,
      position: [0, 1.115, -0.055],
      rotation: [Math.PI / 2 - 0.3, 0, 0],
    },
  ],
  limbs: (side) => {
    // The arm (and its bag) belong to the other side than the leg.
    const hand = -side;
    const x = hand * 0.285;
    const bag = hand === 1 ? COLORS.bagTeal : COLORS.bagMustard;
    return [
      ...leg(side, COLORS.shopperDress, COLORS.skinLight, COLORS.bagTeal),
      ...arm(hand, COLORS.shopperTop, COLORS.skinLight),
      wire(
        [
          [x, 0.33, -0.05],
          [x, 0.42, 0],
          [x, 0.42, 0.06],
          [x, 0.33, 0.11],
        ],
        0.012,
        COLORS.bagBand,
        5,
        3,
      ),
      slab([0.13, 0.25, 0.25], [x, 0.215, 0.03], bag),
      block([x - 0.068, 0.17, -0.098], [x + 0.068, 0.24, 0.158], COLORS.bagBand, [
        "px",
        "nx",
        "pz",
        "nz",
      ]),
      // Tissue paper peeping out of the top.
      ball(0.06, [x, 0.34, -0.02], COLORS.bagTissue, [0.9, 0.6, 1], [5, 3]),
      ball(0.05, [x, 0.34, 0.075], COLORS.bagTissue, [0.9, 0.8, 1], [5, 3]),
    ];
  },
};

/** A man bent under a carrying frame with a tall stack of boxes, taller than his cap. */
const PORTER: Look = {
  body: () => {
    const strap = (side: number): PartSpec =>
      wire(
        [
          [side * 0.1, 0.8, -0.1],
          [side * 0.115, 0.79, 0.09],
          [side * 0.125, 0.66, 0.19],
          [side * 0.13, 0.52, 0.1],
        ],
        0.024,
        COLORS.porterStrap,
        5,
        4,
      );
    const holding = (side: number): PartSpec[] => [
      bar([side * 0.18, 0.73, 0.03], [side * 0.235, 0.57, 0.08], 0.054, COLORS.porterShirt, 7),
      bar([side * 0.23, 0.58, 0.08], [side * 0.14, 0.64, 0.19], 0.038, COLORS.skinTan, 6),
      ball(0.052, [side * 0.13, 0.65, 0.2], COLORS.skinTan, 1, [6, 4]),
    ];
    const boxes = [
      [0.44, 0.24, 0.24, 0.56, COLORS.boxLight],
      [0.38, 0.23, 0.22, 0.795, COLORS.boxDark],
      [0.32, 0.2, 0.22, 1.01, COLORS.boxLight],
      [0.24, 0.14, 0.18, 1.18, COLORS.boxDark],
    ] as const;
    return [
      ball(0.18, [0, 0.6, 0.02], COLORS.porterShirt, [1.06, 1.28, 0.9], [10, 7]),
      tube(0.155, 0.12, [0, 0.41, 0], COLORS.porterTrousers, [0, 0, 0], 10),
      ...head(COLORS.skinTan, 0.05),
      // A flat cap with its peak forward.
      ball(0.2, [0, 1.02, 0.045], COLORS.porterCap, [1.03, 0.62, 1.03], [12, 6]),
      slab([0.24, 0.025, 0.14], [0, 1.03, 0.25], COLORS.porterCap, [0.2, 0, 0]),
      strap(-1),
      strap(1),
      ...holding(-1),
      ...holding(1),
      // The frame: two uprights and a shelf.
      bar([-0.13, 0.42, -0.16], [-0.13, 1.14, -0.16], 0.02, COLORS.woodDark),
      bar([0.13, 0.42, -0.16], [0.13, 1.14, -0.16], 0.02, COLORS.woodDark),
      block([-0.2, 0.41, -0.4], [0.2, 0.44, -0.15], COLORS.woodDark, [
        "px",
        "nx",
        "ny",
        "pz",
        "nz",
      ]),
      ...boxes.flatMap(([w, h, d, y, color], i): PartSpec[] => {
        const z = -0.285;
        const x = [0, 0.015, -0.02, 0.01][i] ?? 0;
        return [
          slab([w, h, d], [x, y, z], color, [0, (i % 2 === 0 ? 1 : -1) * 0.04, 0]),
          block(
            [x - 0.03, y - h / 2, z - d / 2 - 0.004],
            [x + 0.03, y + h / 2 + 0.004, z + d / 2 + 0.004],
            COLORS.boxTape,
            ["py", "nz", "pz"],
          ),
        ];
      }),
      // The rope that holds the stack.
      wire(
        [
          [-0.2, 0.44, -0.13],
          [-0.17, 1, -0.16],
          [-0.13, 1.235, -0.26],
          [0, 1.268, -0.27],
          [0.13, 1.235, -0.26],
          [0.17, 1, -0.16],
          [0.2, 0.44, -0.13],
        ],
        0.014,
        COLORS.rope,
        10,
        4,
      ),
    ];
  },
  limbs: (side) => leg(side, COLORS.porterTrousers, COLORS.porterTrousers, COLORS.shoe),
  alike: true,
};

/** A visitor under a very wide straw hat, a camera on his chest and a round pack on his back. */
const TOURIST: Look = {
  body: () => {
    const dots = [
      [-0.09, 0.71, 0.128],
      [0.1, 0.55, 0.145],
      [0.13, 0.7, 0.09],
      [-0.12, 0.54, 0.13],
      [0.18, 0.58, 0.03],
      [-0.18, 0.64, 0.02],
    ] as const;
    return [
      ball(0.175, [0, 0.61, 0], COLORS.touristShirt, [1.06, 1.18, 0.88], [10, 7]),
      ...dots.map(([x, y, z]) => ball(0.026, [x, y, z], COLORS.touristDot, 1, [4, 3])),
      tube([0.155, 0.16], 0.14, [0, 0.4, 0], COLORS.touristShorts, [0, 0, 0], 10),
      ...head(COLORS.skinLight),
      // The hat, tipped back a little.
      {
        shape: {
          kind: "lathe",
          points: [
            [0.345, 1.045],
            [0.34, 1.065],
            [0.2, 1.085],
            [0.185, 1.16],
            [0.15, 1.225],
            [0, 1.245],
          ],
          segments: 16,
        },
        color: COLORS.straw,
        rotation: [-0.07, 0, 0],
        position: [0, 0, 0.06],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.19,
          radiusBottom: 0.345,
          height: 0.03,
          radialSegments: 16,
        },
        color: COLORS.strawShade,
        position: [0, 1.032, -0.012],
        rotation: [Math.PI - 0.07, 0, 0],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.192,
          radiusBottom: 0.204,
          height: 0.05,
          radialSegments: 16,
          openEnded: true,
        },
        color: COLORS.hatBand,
        position: [0, 1.107, -0.018],
        rotation: [-0.07, 0, 0],
      },
      // The camera on its strap.
      wire(
        [
          [-0.09, 0.79, 0.02],
          [-0.085, 0.72, 0.13],
          [-0.06, 0.63, 0.18],
        ],
        0.012,
        COLORS.camera,
        5,
        4,
      ),
      wire(
        [
          [0.09, 0.79, 0.02],
          [0.085, 0.72, 0.13],
          [0.06, 0.63, 0.18],
        ],
        0.012,
        COLORS.camera,
        5,
        4,
      ),
      slab([0.17, 0.11, 0.08], [0, 0.6, 0.2], COLORS.camera),
      tube(0.042, 0.07, [0, 0.6, 0.26], COLORS.camera, [Math.PI / 2, 0, 0], 10),
      tube(0.03, 0.01, [0, 0.6, 0.297], COLORS.lens, [Math.PI / 2, 0, 0], 10),
      // The pack.
      ball(0.17, [0, 0.62, -0.2], COLORS.pack, [0.95, 1.1, 0.7], [9, 6]),
      slab([0.18, 0.12, 0.08], [0, 0.56, -0.295], COLORS.packDark),
    ];
  },
  limbs: (side) => [
    ...leg(side, COLORS.touristShorts, COLORS.skinLight, COLORS.woodDark),
    ...arm(-side, COLORS.touristShirt, COLORS.skinLight),
  ],
};

const LOOKS: Readonly<Record<WalkerLook, Look>> = {
  shopper: SHOPPER,
  porter: PORTER,
  tourist: TOURIST,
};

/** "walker:<look>": its children "body", "limbs-left" and "limbs-right". */
export function createWalker(ctx: ModelContext, look: WalkerLook): Object3D {
  const { kit } = ctx;
  const root = new Group();
  root.name = ctx.key;
  const { body, limbs, alike } = LOOKS[look];
  for (const [name, parts] of [
    ["body", body],
    ["limbs-left", () => limbs(1)],
    ["limbs-right", () => limbs(-1)],
  ] as const) {
    const moved = alike === true && name === "limbs-right";
    const mesh = new Mesh(
      moved
        ? kit.geometries.get(`walker:${look}|limbs-left`, () => bakeParts(limbs(1)))
        : kit.geometries.get(`walker:${look}|${name}`, () => bakeParts(parts())),
      kit.materials.matte,
    );
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Limbs are slanted by their matrix (swing), which no position, rotation and scale could say.
    if (name !== "body") mesh.matrixAutoUpdate = false;
    if (moved) mesh.matrix.setPosition(-2 * HIP.x, 0, 0);
    root.add(mesh);
  }
  return withMeta(ctx, root, "walker");
}

/** The parts of a walker that walk, found once when the level is built. */
export interface WalkerRig {
  readonly root: Object3D;
  readonly body: Mesh;
  readonly left: Mesh;
  readonly right: Mesh;
  /** Radians of the walk's circle for each tile. */
  readonly pace: number;
}

export function rigWalker(root: Object3D, look: WalkerLook): WalkerRig {
  return {
    root,
    body: meshOf(root, "body"),
    left: meshOf(root, "limbs-left"),
    right: meshOf(root, "limbs-right"),
    pace: (2 * Math.PI) / STRIDE[look],
  };
}

/*
 * A leg and the arm of the other side are one mesh, and swing about different joints: a slant z += k (joint - y) does
 * that for both, with the joint's height a straight line through the hip on one side and the shoulder on the other. It
 * keeps every point at its height, so that the feet stay on the ground.
 */
const ARM_X = SHOULDER.x + 0.05;
const JOINT_SLOPE = (SHOULDER.y - HIP.y) / (HIP.x + ARM_X);
const JOINT_MIDDLE = HIP.y + JOINT_SLOPE * HIP.x;

function swing(limbs: Object3D, side: 1 | -1, reach: number, lift: number): void {
  const k = reach / HIP.y;
  const m = limbs.matrix.elements;
  m[2] = -k * side * JOINT_SLOPE;
  m[6] = -k;
  // The slant is measured from the walker's middle, from which the limbs may stand aside (m[12]).
  m[14] = k * JOINT_MIDDLE + m[2] * (m[12] ?? 0);
  m[13] = lift;
  limbs.matrixWorldNeedsUpdate = true;
}

/**
 * Poses the walk after `walked` tiles: the foot on the ground moves back under the body as fast as the body moves
 * forward, the other one is lifted and swings ahead, the arms (with the bags) go against the legs, and the body bobs
 * and turns a little with each step. The same `walked` gives the same pose: who stops, stands.
 */
export function poseWalk(rig: WalkerRig, walked: number): void {
  const turn = walked * rig.pace;
  // As far as the ground moves under a foot in the middle of a step.
  const far = 1 / rig.pace;
  const reach = Math.sin(turn);
  const speed = Math.cos(turn);
  swing(rig.left, 1, far * reach, LIFT * Math.max(speed, 0));
  swing(rig.right, -1, -far * reach, LIFT * Math.max(-speed, 0));
  rig.body.position.y = BOB * Math.abs(speed);
  rig.body.rotation.y = TWIST * reach;
}
