import { Mesh, type Object3D } from "three";
import { bakeParts, createPrng, type PartSpec } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { markDynamic, type ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE } from "../style/palette.js";
import type { Vec3 } from "../types.js";
import { iconLayer } from "./icons.js";
import { lighten, modelRoot, roundedRect } from "./shared.js";

export const GRILL_ANCHORS = {
  top: [0, 0.65, 0],
  ring: [0, 1.15, 0],
  fx: [0, 0.7, 0],
} as const satisfies ModelAnchors;

export const GRILL = {
  base: { size: [0.92, 0.5, 0.88], radius: 0.05 },
  rim: { width: 0.96, depth: 0.9, wall: 0.05, bottom: 0.5, top: 0.64 },
  coal: { radius: 0.05, y: 0.58 },
  bars: { count: 7, radius: 0.012, length: 0.8, y: 0.64 },
  handle: { x: 0.488, y: 0.57, length: 0.26 },
} as const;
export const GRILL_FOOTPRINT = [0.5, 0.462] as const;

/** Nine lumps in a jittered 3 x 3 grid inside the firebox, the same for every grill. */
function coalSpots(): readonly Vec3[] {
  const next = createPrng(12);
  const spots: Vec3[] = [];
  for (const z of [-0.26, 0, 0.26]) {
    for (const x of [-0.29, 0, 0.29]) {
      spots.push([
        x + (next() - 0.5) * 0.08,
        GRILL.coal.y + (next() - 0.5) * 0.02,
        z + (next() - 0.5) * 0.08,
      ]);
    }
  }
  return spots;
}

function coalParts(color: number, grow: number): PartSpec[] {
  return coalSpots().map((position, i) => ({
    shape: { kind: "icosahedron", radius: GRILL.coal.radius * grow, detail: 0 },
    color,
    position,
    rotation: [i * 0.7, i * 1.3, 0],
  }));
}

/** The hidden glow: the same lumps a hair bigger, unlit warning red. Shared by every grill. */
function heatCoals(kit: RendererKit): Mesh {
  const geometry = kit.geometries.get("station:grill:heat", () =>
    bakeParts(coalParts(PALETTE.warning, 1.08)),
  );
  const mesh = new Mesh(geometry, kit.materials.unlit);
  mesh.name = "heat";
  mesh.visible = false;
  mesh.userData["noOutline"] = true;
  markDynamic(mesh);
  return mesh;
}

/**
 * A charcoal grill: a dark box, an open firebox rim, a bed of embers and a satin grate across the top. It looks the
 * same in every theme, so the geometry is shared by all of them.
 */
export function createGrill(ctx: ModelContext): Object3D {
  const { base, rim, bars, handle } = GRILL;
  const charcoal = lighten(PALETTE.ink, 0.08);
  const rimHeight = rim.top - rim.bottom;
  const body = (): PartSpec[] => [
    {
      shape: { kind: "roundedBox", size: base.size, radius: base.radius },
      color: charcoal,
      position: [0, base.size[1] / 2, 0],
    },
    {
      shape: {
        kind: "extrude",
        outline: roundedRect(rim.width, rim.depth, 0.04, 3),
        holes: [roundedRect(rim.width - 2 * rim.wall, rim.depth - 2 * rim.wall, 0.02, 2)],
        depth: rimHeight,
      },
      color: PALETTE.steelDark,
      // The outline lies in xz, the extrusion rises.
      rotation: [-Math.PI / 2, 0, 0],
      position: [0, rim.bottom, 0],
    },
  ];
  const step = (rim.depth - 2 * rim.wall - 0.08) / (bars.count - 1);
  const grate = (): PartSpec[] => [
    ...Array.from({ length: bars.count }, (_, i): PartSpec => ({
      shape: {
        kind: "capsule",
        radius: bars.radius,
        length: bars.length,
        radialSegments: 6,
        capSegments: 2,
      },
      color: PALETTE.steel,
      rotation: [0, 0, Math.PI / 2],
      position: [0, bars.y, -((bars.count - 1) / 2) * step + i * step],
    })),
    ...[-0.3, 0.3].map((x): PartSpec => ({
      shape: {
        kind: "capsule",
        radius: bars.radius,
        length: rim.depth - 2 * rim.wall - 0.04,
        radialSegments: 6,
        capSegments: 2,
      },
      color: PALETTE.steel,
      rotation: [Math.PI / 2, 0, 0],
      position: [x, bars.y - 2 * bars.radius, 0],
    })),
  ];
  const details = (): PartSpec[] => [
    ...coalParts(PALETTE.ember, 1),
    ...[-1, 1].map((side): PartSpec => ({
      shape: {
        kind: "capsule",
        radius: 0.012,
        length: handle.length,
        radialSegments: 6,
        capSegments: 2,
      },
      color: PALETTE.steel,
      rotation: [Math.PI / 2, 0, 0],
      position: [side * handle.x, handle.y, 0],
    })),
  ];
  return modelRoot(
    ctx,
    "station:grill",
    [
      { name: "body", material: "matte", parts: body },
      { name: "details", material: "matte", outline: false, parts: details },
      { name: "grate", material: "satin", outline: false, parts: grate },
      iconLayer("grill", { y: 0.26, surfaceZ: base.size[2] / 2 }),
    ],
    [heatCoals(ctx.kit)],
    { anchors: GRILL_ANCHORS, footprint: GRILL_FOOTPRINT },
  );
}
