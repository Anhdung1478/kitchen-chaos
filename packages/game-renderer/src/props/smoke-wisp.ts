import { Mesh, ShaderMaterial } from "three";
import { bakeParts, recolor, type GeometryCache } from "../geometry.js";
import type { MaterialLibrary } from "../materials.js";
import { PALETTE } from "../style/palette.js";

/** Each puff climbs from the wisp's own place, grows and fades, as the smoke of the effects does (fx/kinds.ts). */
const VERTEX = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
varying vec3 vNormal;
varying float vAlpha;
void main() {
  float row = floor(position.y / 0.12 + 0.5);
  float f = fract(uTime * 0.6 + row / 3.0);
  vec3 ball = position - vec3(0.0, row * 0.12, 0.0);
  // From behind the food, whichever way it lies: over its middle the smoke would hide it.
  vec4 world = modelMatrix * vec4(ball * (1.0 + 0.6 * f), 1.0);
  world.z -= 0.12;
  world.y += 0.45 * f;
  vColor = color;
  vNormal = mat3(modelViewMatrix) * ball;
  vAlpha = 0.6 * (1.0 - f);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying vec3 vNormal;
varying float vAlpha;
void main() {
  float facing = abs(normalize(vNormal).z);
  gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.0, 1.0, facing));
  #include <colorspace_fragment>
}
`;

const PUFF_Y = [0, 0.12, 0.24] as const;
/** Brightness of a puff's underside (its top is 1), as in the fx puffs. */
const PUFF_SHADE = 0.63;

/** Three small puffs that rise, grow and fade. The caller positions the wisp at the model top. */
export function createSmokeWisp(materials: MaterialLibrary, geometries: GeometryCache): Mesh {
  const geometry = geometries.get("prop:smoke-wisp", () =>
    // Rounded puffs (28 triangles each) shaded like the effects' puffs: 1 at the top of each, PUFF_SHADE below.
    recolor(
      bakeParts(
        PUFF_Y.map((y) => ({
          shape: { kind: "sphere", radius: 0.05, widthSegments: 7, heightSegments: 3 } as const,
          color: PALETTE.burnSmoke,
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
