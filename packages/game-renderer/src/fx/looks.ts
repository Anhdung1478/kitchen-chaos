import {
  BoxGeometry,
  DoubleSide,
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
import { PALETTE } from "../style/palette.js";
import type { ParticleLook } from "./kinds.js";

/**
 * Unit shapes: a particle's `size` is roughly its radius. White vertex colours (the cache's default), tinted by the
 * instance colour, except the flame, which carries its own gradient.
 */
const BUILDERS: Readonly<Record<ParticleLook, () => BufferGeometry>> = {
  // Twenty faces, shaded smooth (normal = position on a unit shape) so a puff reads soft rather than as a rock.
  puff: () => {
    const g = new IcosahedronGeometry(1, 0);
    g.setAttribute("normal", g.getAttribute("position").clone());
    return g;
  },
  // Stretched along y, so a tumbling spark reads as a glint rather than a cube.
  spark: () => new OctahedronGeometry(1, 0).scale(1, 2.2, 1),
  // A flat chip, so a tumbling fleck flashes its face and its edge.
  fleck: () => new BoxGeometry(2, 0.8, 1.4),
  confetti: () => new PlaneGeometry(2, 1.2),
  // Base at the origin, so the flame sits on the emission point and rises from it.
  flame: () =>
    bakeParts([
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0,
          radiusBottom: 0.7,
          height: 2,
          radialSegments: 6,
        },
        color: PALETTE.glow,
        gradient: { axis: "y", from: PALETTE.warning, to: PALETTE.glow },
        position: [0, 1, 0],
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
    case "puff":
    case "fleck":
      return m.matte;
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
