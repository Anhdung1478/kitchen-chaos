import type { Object3D } from "three";
import type { PartSpec } from "../geometry.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { CHEF_STYLES, PALETTE } from "../style/palette.js";
import { ICON, iconLayer } from "./icons.js";
import { lighten, modelRoot } from "./shared.js";

export const TRASH_ANCHORS = {
  top: [0, 0.74, 0],
  ring: [0, 1.15, 0],
  fx: [0, 0.78, 0],
} as const satisfies ModelAnchors;

export const TRASH = {
  /** Bin profile without its bottom (the floor covers it), closed at the lip. */
  bin: [
    [0.3, 0],
    [0.33, 0.55],
    [0.34, 0.555],
    [0.34, 0.58],
    [0, 0.58],
  ],
  /** Lid profile: a closed underside, then the dome up to the knob-less top at the item anchor (0.74). */
  lid: [
    [0, 0.585],
    [0.34, 0.585],
    [0.34, 0.6],
    [0.3, 0.65],
    [0.24, 0.693],
    [0.16, 0.721],
    [0.08, 0.736],
    [0, 0.74],
  ],
  band: { y: 0.46, height: 0.06 },
  icon: { y: 0.29, scale: 0.75 },
} as const;
export const TRASH_FOOTPRINT = [0.34, 0.35] as const;

/** Radius of the bin wall at height y (between the foot and the lip). */
const binRadius = (y: number): number => 0.3 + (0.03 * y) / 0.55;

/** The flat icon backing reaches back far enough that its edges still meet the curved wall below it. */
function iconEmbed(): number {
  const half = (ICON.backing * TRASH.icon.scale) / 2;
  const low = binRadius(TRASH.icon.y - half);
  return binRadius(TRASH.icon.y) - Math.sqrt(low * low - half * half);
}

/** A round pedal bin with a domed lid and a lighter band: the only round station. */
export function createTrash(ctx: ModelContext): Object3D {
  const theme = ctx.variant.theme;
  // The same green everywhere; a brighter shade at night so the bin stands off the dark paving.
  const color = theme === "night-market" ? CHEF_STYLES.basil.uniform : CHEF_STYLES.basil.accent;
  const body = (): PartSpec[] => [
    { shape: { kind: "lathe", points: TRASH.bin, segments: 24 }, color },
    { shape: { kind: "lathe", points: TRASH.lid, segments: 24 }, color },
  ];
  const { band, icon } = TRASH;
  const details = (): PartSpec[] => {
    return [
      {
        shape: {
          kind: "cylinder",
          radiusTop: binRadius(band.y + band.height / 2) + 0.004,
          radiusBottom: binRadius(band.y - band.height / 2) + 0.004,
          height: band.height,
          radialSegments: 24,
          openEnded: true,
        },
        color: lighten(color, 0.6),
        position: [0, band.y, 0],
      },
      {
        shape: { kind: "roundedBox", size: [0.2, 0.02, 0.06], radius: 0.008, segments: 1 },
        color: PALETTE.ink,
        position: [0, 0.734, 0],
      },
      {
        shape: { kind: "roundedBox", size: [0.14, 0.03, 0.06], radius: 0.01, segments: 1 },
        color: PALETTE.ink,
        position: [0, 0.03, 0.32],
      },
    ];
  };
  return modelRoot(
    ctx,
    `station:trash|${theme === "night-market" ? "night" : "day"}`,
    [
      { name: "body", material: "matte", parts: body },
      { name: "details", material: "matte", outline: false, parts: details },
      iconLayer("trash", { y: icon.y, surfaceZ: binRadius(icon.y) }, icon.scale, iconEmbed()),
    ],
    [],
    { anchors: TRASH_ANCHORS, footprint: TRASH_FOOTPRINT },
  );
}
