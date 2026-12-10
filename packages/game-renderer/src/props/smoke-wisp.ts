import { Mesh, ShaderMaterial } from "three";
import { bakeParts, type GeometryCache } from "../geometry.js";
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

/** Three rising, shrinking puffs. The caller positions the wisp at the model top. */
export function createSmokeWisp(materials: MaterialLibrary, geometries: GeometryCache): Mesh {
  const geometry = geometries.get("prop:smoke-wisp", () =>
    bakeParts(
      [0, 0.12, 0.24].map((y) => ({
        shape: { kind: "icosahedron", radius: 0.05, detail: 0 } as const,
        color: PALETTE.smoke,
        position: [0, y, 0] as const,
      })),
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
