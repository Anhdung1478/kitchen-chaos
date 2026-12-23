import type { PartSpec } from "../geometry.js";
import type { LevelTheme } from "../keys.js";
import { PALETTE, THEMES } from "../style/palette.js";
import { DIMENSIONS } from "../style/proportions.js";
import type { ColorValue } from "../types.js";
import { arc, boxFaces } from "./shared.js";

/**
 * The shared counter. It fills its tile exactly (x and z from -0.5 to 0.5) with square sides and back, so counters in
 * a row, back to back or against a wall join without a gap or a groove; only the front edge of the top is rounded.
 * The body stands 0.04 behind the front of the top (the overhang) and has no top or bottom faces: the slab covers one
 * and the floor the other.
 */
export const COUNTER = {
  top: DIMENSIONS.counterTop,
  slabBottom: 0.55,
  half: 0.5,
  bodyFront: 0.46,
  edgeRadius: 0.03,
  toeKick: { width: 0.9, height: 0.06, depth: 0.02 },
  panel: { width: 0.72, height: 0.34, depth: 0.02, bottom: 0.1 },
  skirt: { width: 0.9, depth: 0.015, bottom: 0.14, scallops: 6, dip: 0.045 },
  grooves: { xs: [-0.25, 0, 0.25], width: 0.012, depth: 0.004 },
} as const;

/** Subtle per-tile worktop inset pad so merged counter islands show crisp artisanal tile seams. */
export function topInsetPart(color: ColorValue, top: number = COUNTER.top): PartSpec {
  const pad = 0.47;
  const lip = 0.005;
  return {
    shape: {
      kind: "geometry",
      geometry: boxFaces([-pad, top - lip, -pad], [pad, top, pad], ["px", "nx", "py", "pz", "nz"]),
    },
    color,
  };
}

/** The top slab's side profile (z, y), front edge rounded top and bottom, extruded across the full tile width. */
export function slabPart(color: ColorValue, top: number = COUNTER.top): PartSpec {
  const bottom = COUNTER.slabBottom;
  const r = COUNTER.edgeRadius;
  const h = COUNTER.half;
  const outline = [
    [-h, bottom] as const,
    ...arc(h - r, bottom + r, r, -Math.PI / 2, 0, 3),
    ...arc(h - r, top - r, r, 0, Math.PI / 2, 3),
    [-h, top] as const,
  ];
  return {
    shape: { kind: "extrude", outline, depth: 2 * h, curveSegments: 1 },
    color,
    // Shape x becomes world z, the extrusion runs along world -x.
    rotation: [0, -Math.PI / 2, 0],
    position: [h, 0, 0],
  };
}

/** The cabinet body: four walls from the floor to the slab, no top or bottom. */
export function bodyPart(color: ColorValue, height: number = COUNTER.slabBottom): PartSpec {
  return {
    shape: {
      kind: "geometry",
      geometry: boxFaces(
        [-COUNTER.half, 0, -COUNTER.half],
        [COUNTER.half, height, COUNTER.bodyFront],
        ["px", "nx", "pz", "nz"],
      ),
    },
    color,
  };
}

/** The ink strip along the foot of the front. */
export function toeKickPart(z: number = COUNTER.bodyFront): PartSpec {
  const { width, height, depth } = COUNTER.toeKick;
  return {
    shape: {
      kind: "geometry",
      geometry: boxFaces(
        [-width / 2, 0, z - depth / 2],
        [width / 2, height, z + depth / 2],
        ["px", "nx", "py", "pz"],
      ),
    },
    color: PALETTE.ink,
  };
}

/** A cloth skirt with a scalloped hem hanging under the slab. */
function skirtPart(color: ColorValue): PartSpec {
  const { width, depth, bottom, scallops, dip } = COUNTER.skirt;
  const half = width / 2;
  const step = width / scallops;
  const hem: (readonly [number, number])[] = [];
  for (let i = 0; i < scallops; i += 1) {
    const x0 = half - i * step;
    // Each scallop is a shallow arc hanging down between two hem points.
    for (let k = i === 0 ? 0 : 1; k <= 6; k += 1) {
      const t = k / 6;
      hem.push([x0 - t * step, bottom - dip * Math.sin(t * Math.PI)]);
    }
  }
  return {
    shape: {
      kind: "extrude",
      outline: [[half, COUNTER.slabBottom] as const, ...hem, [-half, COUNTER.slabBottom] as const],
      depth,
    },
    color,
    position: [0, 0, COUNTER.bodyFront],
  };
}

export interface CounterFront {
  /** Panel, skirt, grooves and toe kick: surface details, not outlined. */
  readonly parts: readonly PartSpec[];
  /** z of the surface an icon decal sits on. */
  readonly iconZ: number;
}

/**
 * The theme's counter front: a raised door panel (starter kitchen), a scalloped cloth skirt in accentA (night
 * market), three plank grooves (floating restaurant) or plain (test kitchen); a toe kick on every one.
 */
export function counterFront(theme: LevelTheme): CounterFront {
  const t = THEMES[theme];
  const toe = toeKickPart();
  switch (theme) {
    case "night-market":
      return { parts: [skirtPart(t.accentA), toe], iconZ: COUNTER.bodyFront + COUNTER.skirt.depth };
    case "floating-restaurant": {
      const { xs, width, depth } = COUNTER.grooves;
      const grooves = xs.map((x): PartSpec => ({
        shape: {
          kind: "geometry",
          geometry: boxFaces(
            [x - width / 2, COUNTER.toeKick.height, COUNTER.bodyFront - depth],
            [x + width / 2, COUNTER.slabBottom, COUNTER.bodyFront + depth],
            ["px", "nx", "pz"],
          ),
        },
        color: t.counterPanel,
      }));
      return { parts: [...grooves, toe], iconZ: COUNTER.bodyFront };
    }
    // Until their looks are built, the new themes have the plain front.
    case "busy-street":
    case "sky-balloons":
    case "volcano-rim":
    case "test-kitchen":
      return { parts: [toe], iconZ: COUNTER.bodyFront };
    case "starter-kitchen": {
      const { width, height, depth, bottom } = COUNTER.panel;
      return {
        parts: [
          {
            shape: { kind: "roundedBox", size: [width, height, depth], radius: 0.008, segments: 1 },
            color: t.counterPanel,
            position: [0, bottom + height / 2, COUNTER.bodyFront],
          },
          toe,
        ],
        iconZ: COUNTER.bodyFront + depth / 2,
      };
    }
  }
}
