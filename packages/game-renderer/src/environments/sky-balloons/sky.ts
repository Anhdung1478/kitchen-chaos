import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector4,
} from "three";
import type { RendererKit } from "../../kit.js";
import { markDynamic } from "../../meta.js";
import { createPrng } from "../../prng.js";
import { QUALITY_PRESETS } from "../../scene/quality.js";
import type { LevelLayout } from "../../types.js";
import { markWaterPlane } from "../water-plane.js";
import type { Basket } from "./baskets.js";
import { LIGHTING } from "./lighting.js";
import { COLORS, THEME } from "./palette.js";

/** The sky: one mesh far below the baskets, a large quad with two layers of clouds on it. */
export const SKY = {
  size: 120,
  y: -11,
  /** The clouds lie in a field this wide and deep, and fade out before its edge, where they come in again. */
  field: { width: 66, depth: 46, fadeFrom: 25, fadeTo: 32 },
  /** The far layer is pale and slow, the near one white: height, clouds, puffs of each, drift (tiles per second). */
  far: { y: -10.4, clouds: 26, puffs: 7, drift: 0.11, seed: 41 },
  near: { y: -9, clouds: 38, puffs: 10, drift: 0.24, seed: 512 },
  puff: { small: 0.6, large: 1.9, rise: 0.36, sides: 12 },
  /** The quad fades into the clear colour between these distances. */
  fadeNear: 30,
  fadeFar: 56,
} as const;

/** The most baskets that throw a shadow on the clouds. */
const MAX_SHADOWS = 6;

/** Where the camera's middle ray meets the near clouds, behind the grid's middle. */
const centreOf = (layout: LevelLayout): readonly [number, number] => [
  layout.width / 2,
  layout.height / 2 + 0.7 * SKY.near.y,
];

/**
 * The quad and the puffs round (0, 0). A puff is a low cap, so flat that the game's camera sees all of it: where caps
 * overlap, the higher one shows, and together they draw one heap. The attributes carry what the shader needs, in the
 * names the geometry cache keeps: `uv` = the middle x of the puff's cloud and its drift, `color` = how far inside the
 * cap (0 at its rim), its layer (0 the quad, 0.5 far, 1 near), and 0.
 */
function skyGeometry(): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const h = SKY.size / 2;
  for (const [x, z] of [
    [-h, h],
    [h, h],
    [h, -h],
    [-h, h],
    [h, -h],
    [-h, -h],
  ] as const) {
    position.push(x, SKY.y, z);
    normal.push(0, 1, 0);
    uv.push(0, 0);
    color.push(0, 0, 0);
  }
  const { small, large, rise, sides } = SKY.puff;
  const { width, depth } = SKY.field;
  for (const [layer, tone] of [
    [SKY.far, 0.5],
    [SKY.near, 1],
  ] as const) {
    const next = createPrng(layer.seed);
    const puff = (cloudX: number, cx: number, cz: number, r: number): void => {
      const top = r * rise;
      /** The point at `d` (0 to 1) of the radius towards side `k`. */
      const point = (d: number, k: number): void => {
        const a = (k / sides) * Math.PI * 2;
        const dx = Math.sin(a) * d;
        const dz = Math.cos(a) * d;
        position.push(cx + dx * r, layer.y + top * (1 - d * d), cz + dz * r);
        // Of the paraboloid y = top (1 - d²).
        const n = Math.hypot(2 * rise * d, 1);
        normal.push((2 * rise * dx) / n, 1 / n, (2 * rise * dz) / n);
        uv.push(cloudX, layer.drift);
        color.push(1 - d * d, tone, 0);
      };
      const m = 0.62;
      for (let k = 0; k < sides; k += 1) {
        point(0, k);
        point(m, k);
        point(m, k + 1);
        for (const [d, side] of [
          [m, k],
          [1, k],
          [1, k + 1],
          [m, k],
          [1, k + 1],
          [m, k + 1],
        ] as const)
          point(d, side);
      }
    };
    for (let c = 0; c < layer.clouds; c += 1) {
      // Spread evenly: the golden ratio along x, row after row along z, each moved a little.
      const x = (((c * 0.618 + 0.08 * next()) % 1) - 0.5) * width;
      const z = ((c + next()) / layer.clouds - 0.5) * depth;
      const size = 0.65 + 0.5 * next();
      for (let k = 0; k < layer.puffs; k += 1) {
        const a = next() * Math.PI * 2;
        const off = Math.sqrt(next()) * 2.6 * size;
        const r = (small + (large - small) * (1 - off / 3.4) * (0.35 + 0.65 * next())) * size;
        puff(x, x + Math.cos(a) * off * 1.4, z + Math.sin(a) * off * 0.8, r);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(color, 3));
  return g;
}

const float = (n: number): string => n.toFixed(3);

/** `drift` is the line that moves a cloud, `declare` its uniforms; Low has neither. */
const vertexShader = (declare: string, drift: string): string => /* glsl */ `
attribute vec3 color;
${declare}
varying vec2 vWorld;
varying vec3 vNormalW;
varying vec2 vPuff;
varying float vShown;

const float WIDTH = ${float(SKY.field.width)};

void main() {
  vec3 at = position;
  float cloudX = uv.x;
  ${drift}
  at.x += cloudX - uv.x;
  vPuff = color.rg;
  vNormalW = normal;
  vShown = 1.0 - smoothstep(${float(SKY.field.fadeFrom)}, ${float(SKY.field.fadeTo)}, abs(cloudX));
  vec4 world = modelMatrix * vec4(at, 1.0);
  vWorld = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const TIME = "uniform float uTime;\nuniform float uMotion;";
const DRIFT = "cloudX = mod(uv.x + uv.y * uTime * uMotion + 0.5 * WIDTH, WIDTH) - 0.5 * WIDTH;";

const FRAGMENT = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uPale;
uniform vec3 uCloud;
uniform vec3 uCloudShade;
uniform vec3 uShade;
uniform vec3 uFogColor;
uniform vec3 uSun;
uniform vec4 uBaskets[${MAX_SHADOWS}];
uniform vec2 uCast;
uniform vec2 uCenter;
varying vec2 vWorld;
varying vec3 vNormalW;
varying vec2 vPuff;
varying float vShown;

const float SOFT = 1.5;

void main() {
  vec3 sky = mix(uDeep, uPale, 0.35 + 0.3 * smoothstep(-14.0, 14.0, vWorld.y - uCenter.y));
  // A cloud's rim melts into the sky; its side towards the sun is the brightest.
  float body = smoothstep(0.0, 0.34, vPuff.x) * vShown;
  float sun = smoothstep(0.62, 0.97, dot(normalize(vNormalW), uSun));
  vec3 cloud = mix(uCloudShade, uCloud, sun);
  float near = step(0.75, vPuff.y);
  vec3 color = mix(sky, mix(uPale, cloud, near), body * mix(0.7, 0.95, near));
  // The baskets' soft shadow where the sun throws it.
  vec2 p = vWorld - uCast;
  float shadow = 0.0;
  for (int i = 0; i < ${MAX_SHADOWS}; i++) {
    vec4 b = uBaskets[i];
    vec2 inside = smoothstep(b.xy - SOFT, b.xy + SOFT, p) * (1.0 - smoothstep(b.zw - SOFT, b.zw + SOFT, p));
    shadow = max(shadow, inside.x * inside.y);
  }
  color = mix(color, color * uShade, 0.55 * shadow);
  color = mix(color, uFogColor, smoothstep(${float(SKY.fadeNear)}, ${float(SKY.fadeFar)}, distance(vWorld, uCenter)));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * The sky under the baskets, one draw call: clouds that drift slowly, and the soft shadow of the baskets on them. At
 * Low (no `waterWaves`) the clouds stand still, and so they do under reduced motion. Like the floating restaurant's
 * water it is marked as the level's water plane, is not tone-mapped (it ends in the scene's clear colour), and its two
 * materials are library singletons that the latest sky sets. `dispose` lets go of the kit.
 */
export function createSky(
  kit: RendererKit,
  layout: LevelLayout,
  baskets: readonly Basket[],
): { mesh: Mesh; dispose(): void } {
  const [cx, cz] = centreOf(layout);
  const uniforms = (): Record<string, { value: unknown }> => ({
    uDeep: { value: new Color(COLORS.skyDeep) },
    uPale: { value: new Color(COLORS.skyPale) },
    uCloud: { value: new Color(COLORS.cloud) },
    uCloudShade: { value: new Color(COLORS.cloudShade) },
    uShade: { value: new Color(COLORS.shade) },
    uFogColor: { value: new Color(THEME.background) },
    uSun: { value: null },
    uBaskets: { value: [] },
    uCast: { value: new Vector2() },
    uCenter: { value: new Vector2() },
  });
  const options = {
    fragmentShader: FRAGMENT,
    lights: false,
    fog: false,
    toneMapped: false,
  } as const;
  const drifting = kit.materials.custom(
    "sky-balloons:sky",
    () =>
      new ShaderMaterial({
        ...options,
        uniforms: { ...uniforms(), uTime: kit.time, uMotion: { value: 1 } },
        vertexShader: vertexShader(TIME, DRIFT),
      }),
  );
  const still = kit.materials.custom(
    "sky-balloons:sky-still",
    () =>
      new ShaderMaterial({ ...options, uniforms: uniforms(), vertexShader: vertexShader("", "") }),
  );
  const [sx, sy, sz] = LIGHTING.keyDirection;
  const length = Math.hypot(sx, sy, sz);
  for (const { uniforms: u } of [drifting, still]) {
    if (u["uSun"]) u["uSun"].value = [sx / length, sy / length, sz / length];
    if (u["uBaskets"])
      u["uBaskets"].value = Array.from({ length: MAX_SHADOWS }, (_, i) => {
        const b = baskets[i];
        // A shadow that is not needed lies out of sight.
        return b === undefined
          ? new Vector4(1e4, 1e4, 1e4, 1e4)
          : new Vector4(b.minX, b.minZ, b.maxX, b.maxZ);
      });
    (u["uCast"]?.value as Vector2).set((sx / sy) * SKY.near.y, (sz / sy) * SKY.near.y);
    (u["uCenter"]?.value as Vector2).set(cx, cz);
  }
  const mesh = new Mesh(kit.geometries.get("env:sky-balloons|sky", skyGeometry), drifting);
  mesh.name = "env-sky";
  mesh.position.set(cx, 0, cz);
  // The clouds move in the shader: no bounding sphere to trust.
  mesh.frustumCulled = false;
  markWaterPlane(mesh);
  markDynamic(mesh);

  const apply = (): void => {
    mesh.material = QUALITY_PRESETS[kit.quality].waterWaves ? drifting : still;
    const motion = drifting.uniforms["uMotion"];
    if (motion) motion.value = kit.reducedMotion ? 0 : 1;
  };
  apply();
  const unsubscribes = [kit.onQualityChange(apply), kit.onReducedMotionChange(apply)];
  let disposed = false;
  return {
    mesh,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of unsubscribes) off();
    },
  };
}
