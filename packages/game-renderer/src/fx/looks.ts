import {
  BoxGeometry,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  SphereGeometry,
  type BufferGeometry,
  type Material,
} from "three";
import { bakeParts } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { PALETTE, SLOT_COLOR_HEX } from "../style/palette.js";
import type { ParticleLook } from "./kinds.js";

/** Brightness of a puff's underside; its top is 1. */
const PUFF_SHADE_BOTTOM = 0.63;
/** Height of the flame's collar, of a total height of 2. */
const FLAME_COLLAR = 0.35;

/**
 * Unit shapes: a particle's `size` is roughly its radius. White vertex colours (the cache's default), tinted by the
 * instance colour, except the puff (a baked vertical shade) and the flame (its own gradient).
 */
const BUILDERS: Readonly<Record<ParticleLook, () => BufferGeometry>> = {
  // Drawn unlit, so its shading is baked: vertex colours from 1.0 at the top to 0.63 at the bottom.
  puff: () => {
    const g = new IcosahedronGeometry(1, 1);
    const position = g.getAttribute("position");
    const shade = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) {
      const v = PUFF_SHADE_BOTTOM + (1 - PUFF_SHADE_BOTTOM) * ((position.getY(i) + 1) / 2);
      shade.fill(v, i * 3, i * 3 + 3);
    }
    g.setAttribute("color", new Float32BufferAttribute(shade, 3));
    return g;
  },
  // Stretched along y, so a tumbling spark reads as a glint rather than a cube.
  spark: () => new OctahedronGeometry(1, 0).scale(1, 2.2, 1),
  // A flat chip, so a tumbling fleck flashes its face and its edge.
  fleck: () => new BoxGeometry(2, 0.8, 1.4),
  confetti: () => new PlaneGeometry(2, 1.2),
  // Base at the origin, so the flame sits on the emission point and rises from it: a short red-to-orange collar
  // under an orange-to-yellow tongue, so from above the fire reads orange and yellow, not red.
  flame: () =>
    bakeParts([
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.6,
          radiusBottom: 0.7,
          height: FLAME_COLLAR,
          radialSegments: 6,
        },
        color: PALETTE.flame,
        gradient: { axis: "y", from: PALETTE.warning, to: PALETTE.flame },
        position: [0, FLAME_COLLAR / 2, 0],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0,
          radiusBottom: 0.6,
          height: 2 - FLAME_COLLAR,
          radialSegments: 6,
        },
        color: SLOT_COLOR_HEX.sun,
        gradient: { axis: "y", from: PALETTE.flame, to: SLOT_COLOR_HEX.sun },
        position: [0, FLAME_COLLAR + (2 - FLAME_COLLAR) / 2, 0],
      },
      // A hot core: a narrower, shorter tongue from pale gold to white inside the orange one, so the fire has a
      // bright heart that reads against both dark and light floors.
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0,
          radiusBottom: 0.34,
          height: 1.25,
          radialSegments: 6,
        },
        color: PALETTE.glow,
        gradient: { axis: "y", from: PALETTE.glow, to: PALETTE.white },
        position: [0, FLAME_COLLAR + 0.5, 0],
      },
    ]),
  drop: () => new SphereGeometry(1, 6, 4),
};

/** The look's geometry, from the kit's cache under `fx:<look>` (so the kit disposes it). */
export function lookGeometry(kit: RendererKit, look: ParticleLook): BufferGeometry {
  return kit.geometries.get(`fx:${look}`, BUILDERS[look]);
}

/** The look's material: shared library materials only (the confetti's double-sided one is a named library custom). */
export function lookMaterial(kit: RendererKit, look: ParticleLook): Material {
  const m = kit.materials;
  switch (look) {
    case "fleck":
      return m.matte;
    // A deliberate deviation from the brief's matte puffs: lit, white steam turned tan under the night market's dim
    // warm light. Unlit with baked shading, steam is white and smoke the same grey on every theme.
    case "puff":
    case "spark":
    case "flame":
      return m.unlit;
    case "drop":
      return m.glossy;
    case "confetti":
      return m.custom(
        "fx-confetti",
        () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: DoubleSide }),
      );
  }
}
