import type { Object3D } from "three";
import type { PartSpec } from "../geometry.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { PALETTE, THEMES } from "../style/palette.js";
import { COUNTER } from "./counter-body.js";
import { counterStation } from "./counter.js";
import { iconLayer } from "./icons.js";

export const SERVING_WINDOW_ANCHORS = {
  top: [0, 0.62, 0.08],
  ring: [0, 1.15, 0.2],
} as const satisfies ModelAnchors;

export const SERVING_WINDOW = {
  post: { size: [0.08, 0.8, 0.08], x: 0.44, z: -0.44 },
  header: { size: [0.96, 0.18, 0.1], bottom: 1.32, z: -0.44 },
  rail: { y: 1.285, z: -0.41 },
  bell: { at: [0.33, COUNTER.top, 0.3], radius: 0.07 },
  /** The star on the header is smaller than a counter icon: the header is 0.18 tall. */
  iconScale: 0.45,
} as const;

function frameParts(accent: number): PartSpec[] {
  const { post, header } = SERVING_WINDOW;
  return [
    ...[-post.x, post.x].map((x): PartSpec => ({
      shape: { kind: "roundedBox", size: post.size, radius: 0.015, segments: 1 },
      color: PALETTE.woodDark,
      position: [x, COUNTER.top + post.size[1] / 2, post.z],
    })),
    {
      shape: { kind: "roundedBox", size: header.size, radius: 0.02, segments: 1 },
      color: accent,
      position: [0, header.bottom + header.size[1] / 2, header.z],
    },
  ];
}

function detailParts(): PartSpec[] {
  const { rail, bell } = SERVING_WINDOW;
  const tickets = [-0.22, 0.01, 0.2].map((x, i): PartSpec => ({
    shape: { kind: "roundedBox", size: [0.08, 0.1, 0.005], radius: 0.002, segments: 1 },
    color: PALETTE.white,
    rotation: [0.08, 0, (i - 1) * 0.12],
    position: [x, rail.y - 0.055, rail.z + 0.012],
  }));
  const [bx, by, bz] = bell.at;
  return [
    {
      shape: { kind: "capsule", radius: 0.01, length: 0.72, radialSegments: 6, capSegments: 2 },
      color: PALETTE.steel,
      rotation: [0, 0, Math.PI / 2],
      position: [0, rail.y, rail.z],
    },
    ...tickets,
    {
      shape: {
        kind: "cylinder",
        radiusTop: bell.radius + 0.008,
        radiusBottom: bell.radius + 0.008,
        height: 0.014,
        radialSegments: 16,
      },
      color: PALETTE.ink,
      position: [bx, by + 0.007, bz],
    },
    {
      shape: {
        kind: "lathe",
        points: [
          [0, 0],
          [bell.radius, 0],
          [bell.radius * 0.95, 0.024],
          [bell.radius * 0.76, 0.05],
          [bell.radius * 0.42, 0.066],
          [0, 0.071],
        ],
        segments: 16,
      },
      color: PALETTE.gold,
      position: [bx, by + 0.014, bz],
    },
    {
      shape: { kind: "sphere", radius: 0.016, widthSegments: 8, heightSegments: 6 },
      color: PALETTE.steel,
      position: [bx, by + 0.014 + 0.08, bz],
    },
  ];
}

/** The pass: a golden satin shelf on the counter, two posts and a red header with a star, order tickets and a bell. */
export function createServingWindow(ctx: ModelContext): Object3D {
  const { accentA: accent, servingTop } = THEMES[ctx.variant.theme];
  return counterStation(ctx, {
    type: "serving-window",
    anchors: SERVING_WINDOW_ANCHORS,
    top: servingTop,
    topMaterial: "satin",
    icon: null,
    layers: [
      iconLayer(
        "serving-window",
        {
          y: SERVING_WINDOW.header.bottom + SERVING_WINDOW.header.size[1] / 2,
          surfaceZ: SERVING_WINDOW.header.z + SERVING_WINDOW.header.size[2] / 2,
        },
        SERVING_WINDOW.iconScale,
      ),
    ],
    bodyExtras: () => frameParts(accent),
    details: detailParts,
  });
}
