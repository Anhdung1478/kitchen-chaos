import { Mesh, PlaneGeometry, type Object3D } from "three";
import { createPile } from "../cookware/stacks.js";
import { bakeParts, type PartSpec } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { markDynamic, type ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import type { Vec3 } from "../types.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";
import { boxFaces, darken, turnInside } from "./shared.js";
import { lipParts } from "./washing.js";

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
    [0, 1.02, -0.38],
    [0, 1.04, -0.25],
    [0, 0.99, -0.12],
    [0, 0.91, -0.1],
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
function dishes(kit: RendererKit): Mesh {
  const pile = createPile(kit, { dirty: true, ...SINK.capacity });
  pile.position.set(0, SINK.basinFloor, 0);
  pile.scale.setScalar(SINK.dishScale);
  return pile;
}

/**
 * The counter with a steel top around a deep basin, an arched faucet with two taps, water and dirty dishes. Beside a
 * dish rack a low steel lip runs round the top and on round the rack's, so that the two are one washing place.
 */
export function createSink(ctx: ModelContext): Object3D {
  const { joined } = ctx.variant;
  return counterStation(ctx, {
    type: "sink",
    anchors: SINK_ANCHORS,
    top: null,
    details: () => [basinPart()],
    layers: [
      {
        name: "steel",
        material: "satin",
        parts: () => [stripsPart(), ...faucetParts(), ...(joined === null ? [] : lipParts(joined))],
      },
    ],
    extras: () => [water(ctx.kit), dishes(ctx.kit)],
  });
}
