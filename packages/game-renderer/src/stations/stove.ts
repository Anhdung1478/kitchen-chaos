import { Mesh, type Object3D } from "three";
import { bakeParts } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import type { ModelAnchors } from "../meta.js";
import { markDynamic } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE, THEMES } from "../style/palette.js";
import { COUNTER, toeKickPart } from "./counter-body.js";
import { counterStation } from "./counter.js";
import { darken, mix } from "./shared.js";

export const STOVE_ANCHORS = {
  top: [0, 0.66, 0],
  ring: [0, 1.15, 0],
  fx: [0, 0.8, 0],
} as const satisfies ModelAnchors;

export const BURNER = { radius: 0.2, tube: 0.025, y: 0.635 } as const;
/** The glow ring sits a little higher than the burner, so its crest shows along the burner's top. */
export const HEAT_RING = { radius: 0.2, tube: 0.02, y: 0.645 } as const;
const DOOR = { width: 0.7, height: 0.3, depth: 0.02, bottom: 0.08 } as const;
const KNOB_Y = 0.5;

/** The hidden glow ring: unlit, half warning red and half glow. Its geometry is shared by every stove. */
function heatRing(kit: RendererKit): Mesh {
  const geometry = kit.geometries.get("station:stove:heat", () =>
    bakeParts([
      {
        shape: {
          kind: "torus",
          radius: HEAT_RING.radius,
          tube: HEAT_RING.tube,
          radialSegments: 6,
          tubularSegments: 32,
        },
        color: mix(PALETTE.warning, PALETTE.glow, 0.5),
        rotation: [Math.PI / 2, 0, 0],
        position: [0, HEAT_RING.y, 0],
      },
    ]),
  );
  const mesh = new Mesh(geometry, kit.materials.unlit);
  mesh.name = "heat";
  mesh.visible = false;
  mesh.userData["noOutline"] = true;
  markDynamic(mesh);
  return mesh;
}

/** A satin cooker in the theme's stoveBody: dark cooktop, one big burner ring, an oven door and three red knobs. */
export function createStove(ctx: ModelContext): Object3D {
  const t = THEMES[ctx.variant.theme];
  const front = COUNTER.bodyFront;
  return counterStation(ctx, {
    type: "stove",
    anchors: STOVE_ANCHORS,
    body: t.stoveBody,
    bodyMaterial: "satin",
    top: PALETTE.steelDark,
    themedFront: false,
    icon: { y: DOOR.bottom + DOOR.height / 2, surfaceZ: front + DOOR.depth / 2, scale: 0.78 },
    details: () => [
      {
        shape: {
          kind: "torus",
          radius: BURNER.radius,
          tube: BURNER.tube,
          radialSegments: 6,
          tubularSegments: 32,
        },
        color: PALETTE.ink,
        rotation: [Math.PI / 2, 0, 0],
        position: [0, BURNER.y, 0],
      },
      {
        shape: {
          kind: "roundedBox",
          size: [DOOR.width, DOOR.height, DOOR.depth],
          radius: 0.008,
          segments: 1,
        },
        color: darken(t.stoveBody, 0.1),
        position: [0, DOOR.bottom + DOOR.height / 2, front],
      },
      {
        shape: { kind: "capsule", radius: 0.014, length: 0.46, radialSegments: 8, capSegments: 2 },
        color: PALETTE.steel,
        rotation: [0, 0, Math.PI / 2],
        position: [0, DOOR.bottom + DOOR.height + 0.03, front + 0.016],
      },
      ...[-0.25, 0, 0.25].map((x) => ({
        shape: {
          kind: "cylinder" as const,
          radiusTop: 0.03,
          radiusBottom: 0.03,
          height: 0.03,
          radialSegments: 12,
        },
        color: PALETTE.red,
        rotation: [Math.PI / 2, 0, 0] as const,
        position: [x, KNOB_Y, front + 0.015] as const,
      })),
      toeKickPart(),
    ],
    extras: () => [heatRing(ctx.kit)],
  });
}
