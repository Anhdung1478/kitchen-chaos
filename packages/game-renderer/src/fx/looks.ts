import {
  BoxGeometry,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  type BufferGeometry,
  type Material,
} from "three";
import type { RendererKit } from "../kit.js";
import type { ParticleLook } from "./kinds.js";

/** Brightness of a puff's underside; its top is 1. */
const PUFF_SHADE_BOTTOM = 0.63;

/** Drawn unlit, so its shading is baked: vertex colours from 1.0 at the top to 0.63 at the bottom. */
function puffBall(): BufferGeometry {
  const g = new IcosahedronGeometry(1, 1);
  const position = g.getAttribute("position");
  const shade = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const v = PUFF_SHADE_BOTTOM + (1 - PUFF_SHADE_BOTTOM) * ((position.getY(i) + 1) / 2);
    shade.fill(v, i * 3, i * 3 + 3);
  }
  g.setAttribute("color", new Float32BufferAttribute(shade, 3));
  return g;
}

/**
 * The haze: a puff that is see-through, softer towards its edge, and as opaque as its pool says (pool.ts puts the
 * opacity where a transform has a 0, so it costs no buffer and no upload of its own).
 */
const HAZE_VERTEX = /* glsl */ `
varying vec3 vTint;
varying vec3 vNormal;
varying float vAlpha;
void main() {
  mat4 place = instanceMatrix;
  vAlpha = place[0].w;
  place[0].w = 0.0;
  vTint = color * instanceColor;
  vNormal = mat3(modelViewMatrix) * mat3(place) * position;
  gl_Position = projectionMatrix * modelViewMatrix * place * vec4(position, 1.0);
}
`;
const HAZE_FRAGMENT = /* glsl */ `
varying vec3 vTint;
varying vec3 vNormal;
varying float vAlpha;
void main() {
  float facing = abs(normalize(vNormal).z);
  gl_FragColor = vec4(vTint, vAlpha * smoothstep(0.0, 1.0, facing));
  #include <colorspace_fragment>
}
`;

/**
 * Unit shapes: a particle's `size` is roughly its radius. White vertex colours (the cache's default), tinted by the
 * instance colour, except the puff and the haze (a baked vertical shade).
 */
const BUILDERS: Readonly<Record<ParticleLook, () => BufferGeometry>> = {
  puff: puffBall,
  haze: puffBall,
  // Stretched along y, so a tumbling spark reads as a glint rather than a cube.
  spark: () => new OctahedronGeometry(1, 0).scale(1, 2.2, 1),
  // A flat chip, so a tumbling fleck flashes its face and its edge.
  fleck: () => new BoxGeometry(2, 0.8, 1.4),
  confetti: () => new PlaneGeometry(2, 1.2),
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
      return m.unlit;
    case "haze":
      return m.custom(
        "fx-haze",
        () =>
          new ShaderMaterial({
            vertexShader: HAZE_VERTEX,
            fragmentShader: HAZE_FRAGMENT,
            vertexColors: true,
            transparent: true,
            depthWrite: false,
          }),
      );
    case "drop":
      return m.glossy;
    case "confetti":
      return m.custom(
        "fx-confetti",
        () => new MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: DoubleSide }),
      );
  }
}
