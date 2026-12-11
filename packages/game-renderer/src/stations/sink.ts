import { Group, Mesh, PlaneGeometry, type Object3D } from "three";
import { createStackMesh, setStackCounts } from "../cookware/stacks.js";
import { bakeParts, type PartSpec } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { markDynamic, type ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import type { Vec3 } from "../types.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";
import { boxFaces, darken, turnInside } from "./shared.js";

export const SINK_ANCHORS = {
  top: [0, 0.62, 0],
  ring: [0, 1.2, 0],
  fx: [0, 0.6, 0],
} as const satisfies ModelAnchors;

export const SINK = {
  opening: { width: 0.62, depth: 0.5 },
  basinFloor: 0.42,
  water: { width: 0.6, depth: 0.48, y: 0.52 },
  faucet: [
    [0, 0.62, -0.38],
    [0, 0.95, -0.38],
    [0, 0.97, -0.25],
    [0, 0.92, -0.12],
    [0, 0.84, -0.1],
  ] as const satisfies readonly Vec3[],
  /** Dirty dishes in the basin are drawn at this scale so a plate fits the opening. */
  dishScale: 0.68,
  capacity: { plates: 6, bowls: 4 },
} as const;

/** The top: four steel strips around the opening, as one slab with a hole. */
function stripsPart(): PartSpec {
  const h = COUNTER.half;
  const { width, depth } = SINK.opening;
  return {
    shape: {
      kind: "extrude",
      outline: [
        [-h, -h],
        [h, -h],
        [h, h],
        [-h, h],
      ],
      holes: [
        [
          [-width / 2, -depth / 2],
          [-width / 2, depth / 2],
          [width / 2, depth / 2],
          [width / 2, -depth / 2],
        ],
      ],
      depth: COUNTER.top - COUNTER.slabBottom,
    },
    color: PALETTE.steel,
    rotation: [-Math.PI / 2, 0, 0],
    position: [0, COUNTER.slabBottom, 0],
  };
}

/** Four inner walls and a floor, facing into the basin, from the floor up to the strips. */
function basinPart(): PartSpec {
  const { width, depth } = SINK.opening;
  return {
    shape: {
      kind: "geometry",
      geometry: turnInside(
        boxFaces(
          [-width / 2, SINK.basinFloor, -depth / 2],
          [width / 2, COUNTER.slabBottom, depth / 2],
          ["px", "nx", "ny", "pz", "nz"],
        ),
      ),
    },
    color: darken(PALETTE.steel, 0.15),
  };
}

function faucetParts(): PartSpec[] {
  const end = SINK.faucet[SINK.faucet.length - 1] as Vec3;
  return [
    {
      shape: {
        kind: "tube",
        points: SINK.faucet,
        radius: 0.03,
        tubularSegments: 16,
        radialSegments: 8,
      },
      color: PALETTE.steel,
    },
    {
      shape: { kind: "sphere", radius: 0.03, widthSegments: 8, heightSegments: 6 },
      color: PALETTE.steel,
      position: end,
    },
    ...[-0.13, 0.13].map((x): PartSpec => ({
      shape: {
        kind: "cylinder",
        radiusTop: 0.022,
        radiusBottom: 0.028,
        height: 0.06,
        radialSegments: 10,
      },
      color: PALETTE.steel,
      position: [x, COUNTER.top + 0.03, -0.38],
    })),
  ];
}

/** The hidden water surface, translucent, never outlined and casting no shadow. Shared by every sink. */
function water(kit: RendererKit): Mesh {
  const { width, depth, y } = SINK.water;
  const geometry = kit.geometries.get("station:sink:water", () =>
    bakeParts([
      {
        shape: { kind: "geometry", geometry: new PlaneGeometry(width, depth) },
        color: PALETTE.water,
        rotation: [-Math.PI / 2, 0, 0],
        position: [0, y, 0],
      },
    ]),
  );
  const mesh = new Mesh(geometry, kit.materials.translucent);
  mesh.name = "water";
  mesh.visible = false;
  mesh.castShadow = false;
  mesh.userData["noOutline"] = true;
  markDynamic(mesh);
  return mesh;
}

/** Dirty plates and bowls on the basin floor, empty at first. */
function dishes(kit: RendererKit): Group {
  const group = new Group();
  group.name = "sink-dishes";
  group.position.set(0, SINK.basinFloor, 0);
  group.scale.setScalar(SINK.dishScale);
  group.add(
    createStackMesh(kit, "plate", true, SINK.capacity.plates, 0.03),
    createStackMesh(kit, "bowl", true, SINK.capacity.bowls, 0.06),
  );
  setStackCounts(group, { plates: 0, bowls: 0 });
  markDynamic(group);
  return group;
}

/** The counter with a steel top around a deep basin, an arched faucet with two taps, water and dirty dishes. */
export function createSink(ctx: ModelContext): Object3D {
  return counterStation(ctx, {
    type: "sink",
    anchors: SINK_ANCHORS,
    top: null,
    details: () => [basinPart()],
    layers: [{ name: "steel", material: "satin", parts: () => [stripsPart(), ...faucetParts()] }],
    extras: () => [water(ctx.kit), dishes(ctx.kit)],
  });
}
