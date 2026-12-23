import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { VehicleId } from "../../keys.js";
import type { ModelContext } from "../../registry.js";
import type { ColorValue, Vec3 } from "../../types.js";
import { meshOf, withMeta } from "./model.js";
import { COLORS } from "./palette.js";
import { ball, bar, block, box, slab, tube, wire } from "./shapes.js";

/*
 * The van and the scooter with its sidecar. They face +z and stand on y 0, and just fill the box that knocks a chef
 * out: 1.9 x 0.9 tiles and 1.3 x 0.7 (VEHICLES in game-content). Each has three meshes: the body and two axles, whose
 * wheels turn.
 */

interface Axle {
  readonly name: "axle-front" | "axle-rear";
  readonly z: number;
  readonly radius: number;
  /** Axles of one vehicle with the same name here have the same wheels, and share their geometry. */
  readonly wheels: string;
  /** The wheels, round the axle's own middle. */
  readonly parts: () => PartSpec[];
}

interface Vehicle {
  readonly body: () => PartSpec[];
  readonly axles: readonly Axle[];
}

/** A shape drawn from the side, [z, y], across the vehicle from -half to half in x, its long edges softened. */
function profile(
  outline: readonly (readonly [number, number])[],
  half: number,
  color: ColorValue,
  bevel = 0.04,
): PartSpec {
  return {
    shape: { kind: "extrude", outline, depth: 2 * (half - bevel), bevel, curveSegments: 1 },
    color,
    // The outline's x becomes z, and the depth runs along -x.
    rotation: [0, -Math.PI / 2, 0],
    position: [half - bevel, 0, 0],
  };
}

/** A wheel at `x`; a bar over its hub shows that it turns. `width` along the axle. */
function wheel(x: number, radius: number, width: number): PartSpec[] {
  const across: Vec3 = [0, 0, Math.PI / 2];
  const hub = radius * 0.62;
  return [
    tube(radius, width, [x, 0, 0], COLORS.tyre, across, 14),
    tube(hub, width + 0.012, [x, 0, 0], COLORS.hub, across, 12),
    slab([width + 0.02, hub * 0.4, hub * 1.8], [x, 0, 0], COLORS.hubMark),
  ];
}

const VAN_WHEEL = { radius: 0.17, x: 0.392, width: 0.09 } as const;
const vanWheels = (): PartSpec[] => [
  ...wheel(-VAN_WHEEL.x, VAN_WHEEL.radius, VAN_WHEEL.width),
  ...wheel(VAN_WHEEL.x, VAN_WHEEL.radius, VAN_WHEEL.width),
];

/** A rounded little delivery van: teal below, cream above, a yellow stripe between. */
const VAN: Vehicle = {
  axles: [
    { name: "axle-front", z: 0.56, radius: VAN_WHEEL.radius, wheels: "axle", parts: vanWheels },
    { name: "axle-rear", z: -0.56, radius: VAN_WHEEL.radius, wheels: "axle", parts: vanWheels },
  ],
  body: () => {
    const side = 0.425;
    const glassY = 0.76;
    // The slope of the windscreen, from the bonnet to the roof.
    const lean = Math.atan2(0.2, 0.3);
    const windows = [
      [-0.62, 0.38],
      [-0.18, 0.38],
      [0.24, 0.32],
    ] as const;
    return [
      profile(
        [
          [-0.86, 0.18],
          [0.88, 0.18],
          [0.88, 0.46],
          [0.8, 0.58],
          [-0.88, 0.58],
          [-0.88, 0.26],
        ],
        side,
        COLORS.vanBody,
      ),
      profile(
        [
          [-0.86, 0.6],
          [0.74, 0.6],
          [0.54, 0.95],
          [0.44, 1.0],
          [-0.82, 1.0],
          [-0.87, 0.94],
        ],
        side - 0.015,
        COLORS.vanRoof,
      ),
      block([-side - 0.004, 0.55, -0.9], [side + 0.004, 0.615, 0.8], COLORS.vanStripe, [
        "px",
        "nx",
        "nz",
      ]),
      // Glass: the windscreen with a streak of light, the side windows, the back window.
      slab([0.68, 0.34, 0.02], [0, glassY + 0.012, 0.685], COLORS.glass, [-lean, 0, 0]),
      slab([0.06, 0.3, 0.024], [0.18, glassY + 0.012, 0.686], COLORS.glassShine, [-lean, 0, 0.3]),
      ...windows.map(([z, length]) =>
        slab([2 * side - 0.018, 0.21, length], [0, 0.8, z], COLORS.glass),
      ),
      slab([0.52, 0.2, 0.02], [0, 0.8, -0.9], COLORS.glass),
      // The roof: ribs along it.
      ...[-0.26, -0.13, 0, 0.13, 0.26].map((x) =>
        slab([0.035, 0.03, 1.12], [x, 1.045, -0.2], COLORS.vanRib),
      ),
      // The face: two round lamps, a grille, bumpers and tail lamps.
      ...[-0.28, 0.28].flatMap((x) => [
        tube(0.085, 0.03, [x, 0.42, 0.915], COLORS.vanRoof, [Math.PI / 2, 0, 0], 12),
        tube(0.066, 0.036, [x, 0.42, 0.92], COLORS.headlamp, [Math.PI / 2, 0, 0], 12),
        slab([0.09, 0.13, 0.03], [x * 1.18, 0.42, -0.918], COLORS.tail),
      ]),
      slab([0.3, 0.05, 0.02], [0, 0.42, 0.92], COLORS.dark),
      box([0.84, 0.09, 0.05], [0, 0.23, 0.918], COLORS.bumper, [0, 0, 0], 0.02),
      box([0.84, 0.09, 0.05], [0, 0.23, -0.918], COLORS.bumper, [0, 0, 0], 0.02),
      // Dark arches over the wheels, and the floor between them.
      ...[-0.56, 0.56].map((z) =>
        tube(0.2, 2 * side + 0.006, [0, 0.215, z], COLORS.dark, [0, 0, Math.PI / 2], 14),
      ),
      block([-0.36, 0.1, -0.8], [0.36, 0.2, 0.8], COLORS.dark, ["px", "nx", "ny", "pz", "nz"]),
      // Mirrors.
      ...[-1, 1].map((s) =>
        box([0.05, 0.09, 0.05], [s * 0.42, 0.71, 0.66], COLORS.vanBody, [0, 0, 0], 0.012),
      ),
    ];
  },
};

const RIDE = 0.17;
const SIDECAR = -0.165;
/** The middle of the tub along the scooter: its wheel stands beside the back half. */
const TUB = -0.16;
const SCOOTER_WHEEL = 0.125;

/** A scooter with a helmeted rider, and a dog in goggles in the sidecar on its right. */
const SCOOTER: Vehicle = {
  axles: [
    {
      name: "axle-front",
      z: 0.49,
      wheels: "axle-front",
      radius: SCOOTER_WHEEL,
      parts: () => wheel(RIDE, SCOOTER_WHEEL, 0.075),
    },
    {
      name: "axle-rear",
      z: -0.4,
      wheels: "axle-rear",
      radius: SCOOTER_WHEEL,
      parts: () => [...wheel(RIDE, SCOOTER_WHEEL, 0.075), ...wheel(-0.312, SCOOTER_WHEEL, 0.05)],
    },
  ],
  body: () => {
    const x = RIDE;
    const limb = (from: Vec3, to: Vec3, radius: number, color: ColorValue): PartSpec =>
      bar(from, to, radius, color, 7);
    return [
      // The scooter: mudguard, front shield, floorboard, the round tail with its seat.
      ball(0.13, [x, 0.17, 0.49], COLORS.scooterBody, [0.55, 0.92, 1.18], [9, 6]),
      box([0.27, 0.4, 0.05], [x, 0.36, 0.335], COLORS.scooterBody, [-0.22, 0, 0], 0.022),
      slab([0.16, 0.26, 0.05], [x, 0.38, 0.35], COLORS.scooterPanel, [-0.22, 0, 0]),
      slab([0.22, 0.05, 0.4], [x, 0.165, 0.13], COLORS.scooterPanel),
      ball(0.17, [x, 0.29, -0.33], COLORS.scooterBody, [0.8, 0.86, 1.78], [10, 7]),
      box([0.19, 0.07, 0.46], [x, 0.435, -0.28], COLORS.seat, [0, 0, 0], 0.03),
      slab([0.12, 0.06, 0.03], [x, 0.32, -0.625], COLORS.tail),
      // Steering column, handlebar, headlamp.
      limb([x, 0.5, 0.31], [x, 0.62, 0.27], 0.028, COLORS.bumper),
      limb([x - 0.16, 0.63, 0.24], [x + 0.16, 0.63, 0.24], 0.02, COLORS.seat),
      ball(0.07, [x, 0.62, 0.32], COLORS.scooterBody, [1, 0.9, 1], [7, 5]),
      ball(0.05, [x, 0.62, 0.37], COLORS.headlamp, [1, 1, 0.7], [7, 4]),
      // The rider.
      ball(0.15, [x, 0.62, -0.15], COLORS.riderCoat, [1, 1.3, 0.85], [9, 6]),
      ...[-1, 1].flatMap((s) => [
        limb([x + s * 0.11, 0.72, -0.12], [x + s * 0.13, 0.6, 0.06], 0.042, COLORS.riderCoat),
        limb([x + s * 0.13, 0.6, 0.06], [x + s * 0.13, 0.645, 0.22], 0.036, COLORS.riderCoat),
        ball(0.04, [x + s * 0.135, 0.645, 0.235], COLORS.leather, 1, [5, 4]),
        limb([x + s * 0.07, 0.47, -0.12], [x + s * 0.09, 0.42, 0.13], 0.055, COLORS.porterTrousers),
        limb([x + s * 0.09, 0.42, 0.13], [x + s * 0.075, 0.22, 0.15], 0.042, COLORS.porterTrousers),
        slab([0.075, 0.06, 0.15], [x + s * 0.075, 0.215, 0.19], COLORS.shoe),
      ]),
      ball(0.12, [x, 0.9, -0.1], COLORS.skinTan, 1, [8, 6]),
      ball(0.152, [x, 0.935, -0.115], COLORS.helmet, [1, 0.95, 1.05], [11, 7]),
      slab([0.23, 0.075, 0.05], [x, 0.9, 0.012], COLORS.glass),
      // The sidecar: a boat-shaped tub with a cream rim, held by two struts.
      ball(0.2, [SIDECAR, 0.26, TUB], COLORS.sidecar, [0.72, 0.8, 2.15], [10, 7]),
      ball(0.2, [SIDECAR, 0.365, TUB - 0.05], COLORS.seat, [0.5, 0.25, 0.95], [8, 4]),
      {
        shape: { kind: "torus", radius: 0.12, tube: 0.02, radialSegments: 4, tubularSegments: 14 },
        color: COLORS.scooterPanel,
        position: [SIDECAR, 0.4, TUB - 0.05],
        rotation: [Math.PI / 2, 0, 0],
        scale: [0.92, 1.72, 1],
      },
      ball(0.03, [SIDECAR, 0.29, TUB + 0.425], COLORS.headlamp, 1, [5, 4]),
      limb([SIDECAR, 0.2, 0.05], [x, 0.18, 0.05], 0.02, COLORS.bumper),
      limb([SIDECAR, 0.2, -0.3], [x, 0.18, -0.3], 0.02, COLORS.bumper),
      // The mudguard over its wheel.
      ball(0.15, [-0.3, 0.185, -0.4], COLORS.scooterPanel, [0.3, 0.9, 1.05], [8, 5]),
      // The passenger.
      ball(0.09, [SIDECAR, 0.44, TUB - 0.06], COLORS.dogFur, [0.95, 1.2, 0.9], [7, 5]),
      ball(0.1, [SIDECAR, 0.6, TUB - 0.03], COLORS.dogFur, [1, 0.92, 1], [8, 6]),
      ball(0.05, [SIDECAR, 0.575, TUB + 0.07], COLORS.dogFur, [0.9, 0.75, 1.1], [6, 5]),
      ball(0.02, [SIDECAR, 0.59, TUB + 0.122], COLORS.eye, 1, [5, 3]),
      ...[-1, 1].map((s) =>
        ball(0.055, [SIDECAR + s * 0.1, 0.6, TUB - 0.07], COLORS.dogEar, [0.45, 1.25, 0.9], [6, 4]),
      ),
      slab([0.17, 0.045, 0.03], [SIDECAR, 0.635, TUB + 0.062], COLORS.glass, [-0.3, 0, 0]),
      wire(
        [
          [SIDECAR - 0.08, 0.5, TUB + 0.02],
          [SIDECAR, 0.49, TUB + 0.06],
          [SIDECAR + 0.08, 0.5, TUB + 0.02],
        ],
        0.024,
        COLORS.scarf,
        6,
        5,
      ),
    ];
  },
};

const VEHICLES: Readonly<Record<VehicleId, Vehicle>> = { van: VAN, scooter: SCOOTER };

/** "vehicle:<id>": its children "body", "axle-front" and "axle-rear". */
export function createVehicle(ctx: ModelContext, id: VehicleId): Object3D {
  const { kit } = ctx;
  const root = new Group();
  root.name = ctx.key;
  const { body, axles } = VEHICLES[id];
  const add = (name: string, parts: () => PartSpec[], shape = name): Mesh => {
    const mesh = new Mesh(
      kit.geometries.get(`vehicle:${id}|${shape}`, () => bakeParts(parts())),
      kit.materials.matte,
    );
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  add("body", body);
  for (const { name, z, radius, wheels, parts } of axles)
    add(name, parts, wheels).position.set(0, radius, z);
  return withMeta(ctx, root, "vehicle");
}

/** A vehicle and its axles, found once when the level is built. */
export interface VehicleRig {
  readonly root: Object3D;
  readonly body: Mesh;
  readonly front: Mesh;
  readonly rear: Mesh;
  /** The radius of the wheels: how far one radian rolls. */
  readonly radius: number;
}

export function rigVehicle(root: Object3D): VehicleRig {
  const front = meshOf(root, "axle-front");
  // The axle is as high as its wheels are big.
  return {
    root,
    body: meshOf(root, "body"),
    front,
    rear: meshOf(root, "axle-rear"),
    radius: front.position.y,
  };
}

/** Turns the wheels as far as they roll over `distance` tiles. */
export function rollWheels(rig: VehicleRig, distance: number): void {
  const turn = distance / rig.radius;
  rig.front.rotation.x = turn;
  rig.rear.rotation.x = turn;
}
