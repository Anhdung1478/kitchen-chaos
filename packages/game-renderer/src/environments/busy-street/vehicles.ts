import { Group, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { VehicleId } from "../../keys.js";
import { instancedMaterial } from "../../materials.js";
import type { ModelContext } from "../../registry.js";
import type { ColorValue, Vec3 } from "../../types.js";
import { meshOf, withMeta } from "./model.js";
import { COLORS } from "./palette.js";
import { ball, bar, block, box, slab, tube, wire } from "./shapes.js";

/*
 * The van and the scooter with its sidecar. They face +z and stand on y 0, and just fill the box that knocks a chef
 * out: 1.9 x 0.9 tiles and 1.3 x 0.7 (VEHICLES in game-content). Each has two meshes: the body, and
 * all its wheels in one, which turn.
 */

interface Wheels {
  readonly radius: number;
  /** The width the wheel is modelled with; one that is narrower is the same wheel, squeezed. */
  readonly width: number;
  /** Where each stands: across the vehicle, along it, and its width. */
  readonly at: readonly (readonly [x: number, z: number, width: number])[];
}

interface Vehicle {
  readonly body: () => PartSpec[];
  readonly wheels: Wheels;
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

/** A wheel round its own middle; a bar over its hub shows that it turns. `width` along the axle. */
function wheel({ radius, width }: Wheels): PartSpec[] {
  const across: Vec3 = [0, 0, Math.PI / 2];
  const hub = radius * 0.62;
  return [
    tube(radius, width, [0, 0, 0], COLORS.tyre, across, 14),
    tube(hub, width + 0.012, [0, 0, 0], COLORS.hub, across, 12),
    slab([width + 0.02, hub * 0.4, hub * 1.8], [0, 0, 0], COLORS.hubMark),
  ];
}

const VAN_WHEELS: Wheels = {
  radius: 0.17,
  width: 0.09,
  at: [0.56, -0.56].flatMap((z) => [-0.392, 0.392].map((x) => [x, z, 0.09] as const)),
};

/** A rounded little delivery van: teal below, cream above, a yellow stripe between. */
const VAN: Vehicle = {
  wheels: VAN_WHEELS,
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
const SCOOTER_WHEELS: Wheels = {
  radius: 0.125,
  width: 0.075,
  // The scooter's own two, and the sidecar's narrower one.
  at: [
    [RIDE, 0.49, 0.075],
    [RIDE, -0.4, 0.075],
    [-0.312, -0.4, 0.05],
  ],
};

/** A scooter with a helmeted rider, and a dog in goggles in the sidecar on its right. */
const SCOOTER: Vehicle = {
  wheels: SCOOTER_WHEELS,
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

/** "vehicle:<id>": its children "body" and "wheels", an instanced mesh with a copy for each wheel. */
export function createVehicle(ctx: ModelContext, id: VehicleId): Object3D {
  const { kit } = ctx;
  const { matte } = kit.materials;
  const root = new Group();
  root.name = ctx.key;
  const shape = VEHICLES[id];
  const body = new Mesh(
    kit.geometries.get(`vehicle:${id}|body`, () => bakeParts(shape.body())),
    matte,
  );
  body.name = "body";
  const wheels = new InstancedMesh(
    kit.geometries.get(`vehicle:${id}|wheel`, () => bakeParts(wheel(shape.wheels))),
    instancedMaterial(kit.materials, matte),
    shape.wheels.at.length,
  );
  wheels.name = "wheels";
  for (const mesh of [body, wheels]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  turnWheels(wheels, shape.wheels, 0);
  return withMeta(ctx, root, "vehicle");
}

const MATRIX = new Matrix4();
const NARROW = new Vector3(1, 1, 1);

function turnWheels(wheels: InstancedMesh, { radius, width, at }: Wheels, turn: number): void {
  for (let i = 0; i < at.length; i += 1) {
    const spot = at[i];
    if (spot === undefined) continue;
    NARROW.x = spot[2] / width;
    // An axle is as high as its wheels are big.
    MATRIX.makeRotationX(turn).scale(NARROW).setPosition(spot[0], radius, spot[1]);
    wheels.setMatrixAt(i, MATRIX);
  }
  wheels.instanceMatrix.needsUpdate = true;
}

/** A vehicle and its wheels, found once when the level is built. */
export interface VehicleRig {
  readonly root: Object3D;
  readonly body: Mesh;
  readonly wheels: InstancedMesh;
  readonly id: VehicleId;
  /** The radius of the wheels: how far one radian rolls. */
  readonly radius: number;
}

export function rigVehicle(root: Object3D, id: VehicleId): VehicleRig {
  const wheels = meshOf(root, "wheels");
  if (!(wheels instanceof InstancedMesh)) throw new Error(`rigVehicle: no wheels in ${root.name}`);
  return { root, body: meshOf(root, "body"), wheels, id, radius: VEHICLES[id].wheels.radius };
}

/** Turns the wheels as far as they roll over `distance` tiles. */
export function rollWheels(rig: VehicleRig, distance: number): void {
  turnWheels(rig.wheels, VEHICLES[rig.id].wheels, distance / rig.radius);
}
