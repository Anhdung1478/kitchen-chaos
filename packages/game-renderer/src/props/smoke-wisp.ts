import { Mesh, ShaderMaterial } from "three";
import { bakeParts, recolor, type GeometryCache } from "../geometry.js";
import type { MaterialLibrary } from "../materials.js";
import { PALETTE } from "../style/palette.js";

const VERTEX = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
void main() {
  float phase = floor(position.y / 0.12 + 0.5) / 3.0;
  float f = fract(uTime * 0.6 + phase);
  vec3 centre = vec3(0.0, floor(position.y / 0.12 + 0.5) * 0.12, 0.0);
  vec3 p = centre + (position - centre) * sin(3.14159 * f);
  p.y += f * 0.3;
  vColor = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 0.6);
  #include <colorspace_fragment>
}
`;

const PUFF_Y = [0, 0.12, 0.24] as const;
/** Brightness of a puff's underside (its top is 1), as in the fx puffs. */
const PUFF_SHADE = 0.63;

/** Three rising, shrinking puffs. The caller positions the wisp at the model top. */
export function createSmokeWisp(materials: MaterialLibrary, geometries: GeometryCache): Mesh {
  const geometry = geometries.get("prop:smoke-wisp", () =>
    // Rounded puffs (28 triangles each) shaded like the effects' puffs: 1 at the top of each, PUFF_SHADE below.
    recolor(
      bakeParts(
        PUFF_Y.map((y) => ({
          shape: { kind: "sphere", radius: 0.05, widthSegments: 7, heightSegments: 3 } as const,
          color: PALETTE.smoke,
          position: [0, y, 0] as const,
        })),
      ),
      ([r, g, b], [, y]) => {
        const local = y - Math.round(y / 0.12) * 0.12;
        const k = PUFF_SHADE + (1 - PUFF_SHADE) * Math.min(1, Math.max(0, (local / 0.05 + 1) / 2));
        return [r * k, g * k, b * k];
      },
    ),
  );
  const material = materials.custom(
    "smoke-wisp",
    () =>
      new ShaderMaterial({
        uniforms: { uTime: materials.time },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
      }),
  );
  const mesh = new Mesh(geometry, material);
  mesh.name = "smoke-wisp";
  mesh.castShadow = false;
  // The puffs rise outside the rest-pose bounds.
  mesh.frustumCulled = false;
  return mesh;
}
