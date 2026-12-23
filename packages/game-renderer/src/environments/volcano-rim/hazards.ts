import { Group, Mesh, type Material, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { HazardId } from "../../keys.js";
import type { MaterialLibrary } from "../../materials.js";
import { setModelMeta } from "../../meta.js";
import { createPrng } from "../../prng.js";
import type { ModelContext } from "../../registry.js";
import type { Vec3 } from "../../types.js";
import { facetPart, flatFan, flatRing, quad, type Flat } from "./facets.js";
import { COLORS } from "./palette.js";
import { lump } from "./rocks.js";

/*
 * What an eruption brings. Every mesh lies on its model's origin, so that movers.ts can instance it. The flames of a
 * floor fire are no part of the model: they are the effect loop "flames" (fx/), started by the client.
 */

/** The middle of the ember rests this high over the floor when it lands. */
export const EMBER_RADIUS = 0.22;

/** The shadow's ring; the fill grows from nothing to its inner edge. */
const RING = { inner: 0.35, rim: 0.415, outer: 0.47, segments: 32 } as const;

/**
 * A dark rock that has cracked open: three plates of crust round a hot core, so that the glow shows in the seams
 * towards the camera. Over it, clear of the rock, thin pale streaks tell that it falls. No tongue of fire: that is the
 * sign of a burning tile.
 */
function ember(): PartSpec[] {
  // Where the plates lie, as seen by the camera, which looks down at 55 degrees.
  const plates = [0.35, 0.35 + (Math.PI * 2) / 3, 0.35 + (Math.PI * 4) / 3].map((a): Vec3 => {
    const [right, up, near] = [0.155 * Math.cos(a), 0.155 * Math.sin(a), 0.07];
    return [right, up * 0.57 + near * 0.82, near * 0.57 - up * 0.82];
  });
  return [
    {
      shape: { kind: "geometry", geometry: lump(3) },
      color: COLORS.cinder,
      scale: EMBER_RADIUS,
    },
    ...plates.map((position, i): PartSpec => ({
      shape: { kind: "geometry", geometry: lump(4 + i) },
      color: COLORS.cinderCrust,
      gradient: { axis: "y", from: COLORS.cinderCrust, to: COLORS.cinderCrustTop },
      position,
      scale: 0.165,
    })),
    ...[
      { at: 0, from: 0.44, height: 0.7 },
      { at: 0.12, from: 0.52, height: 0.3 },
      { at: -0.14, from: 0.36, height: 0.44 },
    ].map(({ at, from, height }): PartSpec => ({
      shape: {
        kind: "cylinder",
        radiusTop: 0.006,
        radiusBottom: 0.018,
        height,
        radialSegments: 4,
        openEnded: true,
      },
      color: COLORS.streak,
      position: [at, from + height / 2, 0],
    })),
  ];
}

/** Always in full size: it marks the tile from the first moment. A black band in a pale rim. */
function shadowRing(): PartSpec[] {
  const { inner, rim, outer, segments } = RING;
  return [
    facetPart(flatRing(inner, rim, 0, segments), COLORS.shadow),
    facetPart(flatRing(rim, outer, 0, segments), COLORS.shadowRim),
  ];
}

/** Grows with the shadow until it meets the ring: a black disc with a pale edge of its own. */
function shadowFill(): PartSpec[] {
  const { inner, segments } = RING;
  return [
    facetPart(flatRing(0, inner - 0.035, 0, segments), COLORS.shadow),
    facetPart(flatRing(inner - 0.035, inner, 0, segments), COLORS.shadowRim),
  ];
}

/** A ragged patch about `radius` wide that stays inside its tile, its corners counter-clockwise. */
function patch(radius: number, seed: number): Flat[] {
  const next = createPrng(seed);
  return Array.from({ length: 14 }, (_, i): Flat => {
    const a = (i / 14) * Math.PI * 2;
    // Squarer than a circle: it fills the tile.
    const square = Math.min(1.22, 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))));
    const r = radius * square * (0.88 + 0.12 * next());
    return [r * Math.cos(a), -r * Math.sin(a)];
  });
}

/** The burnt tile: a black patch in a rim of pale ash, the ember's remains in the middle. */
function burntTile(): PartSpec[] {
  const next = createPrng(23);
  return [
    facetPart(flatFan(patch(0.485, 21), 0.006), COLORS.scorchedAsh),
    facetPart(flatFan(patch(0.42, 22), 0.012), COLORS.scorched),
    ...[0, 1, 2, 3, 4, 5].map((i): PartSpec => {
      const a = i * 1.05 + 0.3;
      const size = 0.05 + 0.035 * next();
      const r = 0.2 + 0.14 * next();
      return {
        shape: { kind: "geometry", geometry: lump(30 + i) },
        color: i % 2 === 0 ? COLORS.scorched : COLORS.ash,
        position: [r * Math.cos(a), size * 0.6, r * Math.sin(a)],
        scale: size,
      };
    }),
  ];
}

/** What still glows in it: cracks running out from the middle, and the ember. */
function burntGlow(): PartSpec[] {
  const next = createPrng(24);
  const cracks = Array.from({ length: 7 }, (_, i): Vec3[] => {
    const a = (i / 7) * Math.PI * 2 + 0.4 * next();
    const bend = a + 0.5 * (next() - 0.5);
    const at = (angle: number, r: number, off: number): Vec3 => [
      r * Math.cos(angle) - off * Math.sin(angle),
      0.016,
      -r * Math.sin(angle) - off * Math.cos(angle),
    ];
    const far = 0.3 + 0.08 * next();
    return [
      ...quad(
        at(a, 0.08, -0.028),
        at(bend, 0.22, -0.018),
        at(bend, 0.22, 0.018),
        at(a, 0.08, 0.028),
      ),
      at(bend, 0.22, -0.018),
      at(bend, far, 0),
      at(bend, 0.22, 0.018),
    ];
  }).flat();
  return [
    facetPart(cracks, COLORS.scorchedHot),
    {
      shape: { kind: "geometry", geometry: lump(3) },
      color: COLORS.scorchedHot,
      position: [0, 0.05, 0],
      scale: [0.14, 0.09, 0.14],
    },
  ];
}

interface HazardPart {
  readonly name: string;
  readonly material: "unlit" | "matte";
  readonly parts: () => PartSpec[];
}

const HAZARDS: Readonly<Record<HazardId, readonly HazardPart[]>> = {
  ember: [{ name: "ember", material: "unlit", parts: ember }],
  shadow: [
    { name: "shadow-ring", material: "unlit", parts: shadowRing },
    { name: "shadow-fill", material: "unlit", parts: shadowFill },
  ],
  "floor-fire": [
    { name: "burnt-tile", material: "matte", parts: burntTile },
    { name: "burnt-glow", material: "unlit", parts: burntGlow },
  ],
};

/** The model of "hazard:<id>": one mesh for each of its parts. */
export function createHazard(ctx: ModelContext, id: HazardId): Object3D {
  const { kit, key } = ctx;
  const materials: Pick<MaterialLibrary, HazardPart["material"]> = kit.materials;
  const root = new Group();
  root.name = key;
  for (const { name, material, parts } of HAZARDS[id]) {
    const look: Material = materials[material];
    const mesh = new Mesh(
      kit.geometries.get(`${key}|${name}`, () => bakeParts(parts())),
      look,
    );
    mesh.name = name;
    root.add(mesh);
  }
  setModelMeta(root, {
    key,
    family: "hazard",
    blockout: false,
    anchors: {},
    footprint: [0.5, 0.5],
  });
  return root;
}
