import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector4,
  type BufferGeometry,
  type DataTexture,
} from "three";
import type { RendererKit } from "../../kit.js";
import { markDynamic } from "../../meta.js";
import { QUALITY_PRESETS } from "../../scene/quality.js";
import { PALETTE, THEMES } from "../../style/palette.js";
import type { LevelLayout, QualityLevel } from "../../types.js";
import { markWaterPlane } from "../water-plane.js";
import { computeShoreField, createShoreTexture, shoreRect } from "./shore-field.js";

/** The water plane: its size, height and segments (with waves), the wave height and the horizon fade radii. */
export const WATER = {
  size: 80,
  y: -0.25,
  /** Grid segments with waves at high; medium uses `mediumSegments` (1 unit cells still carry the 4-unit waves). */
  segments: 160,
  mediumSegments: 80,
  waveAmp: 0.03,
  /** The time the caustics and foam are frozen at under reduced motion. */
  stillTime: 2.4,
  fadeNear: 22,
  fadeFar: 40,
} as const;

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uWaveAmp;
varying vec2 vWorld;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  world.y += uWaveAmp * 0.5 * (sin(world.x * 1.3 + uTime * 1.1) + sin(world.z * 1.7 - uTime * 0.9));
  vWorld = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uMotion;
uniform float uStillTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uFogColor;
uniform sampler2D uShore;
uniform vec4 uShoreRect;
uniform vec2 uCenter;
uniform float uFadeNear;
uniform float uFadeFar;
varying vec2 vWorld;

void main() {
  float x = vWorld.x;
  float z = vWorld.y;
  float t = mix(uStillTime, uTime, uMotion);
  // Distance to the shore in tiles, clamped at 1; open water outside the field.
  vec2 uv = (vWorld - uShoreRect.xy) / uShoreRect.zw;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float d = mix(1.0, texture2D(uShore, clamp(uv, 0.0, 1.0)).r, inside);
  vec3 color = mix(uShallow, uDeep, smoothstep(0.0, 1.0, d));
  // Toon caustics: thin bright bands where two warped sine fields peak together.
  float n = sin(x * 3.1 + sin(z * 2.3 + t * 0.6) * 1.4 + t * 0.8)
    * sin(z * 2.7 + sin(x * 1.9 - t * 0.5) * 1.2 - t * 0.7);
  color += 0.12 * step(0.82, n) * (1.0 - 0.5 * d);
  // Shore foam with a slowly wobbling edge.
  float foam = 1.0 - step(0.12 + 0.04 * sin(t * 2.0 + (x + z) * 4.0), d);
  color = mix(color, uFoam, foam);
  // Fade into the sky at the horizon.
  color = mix(color, uFogColor, smoothstep(uFadeNear, uFadeFar, distance(vWorld, uCenter)));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/** Low quality: no waves, no caustics, no sines: the shore tint and a still foam line, then the horizon fade. */
const FLAT_VERTEX = /* glsl */ `
varying vec2 vWorld;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FLAT_FRAGMENT = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uFogColor;
uniform sampler2D uShore;
uniform vec4 uShoreRect;
uniform vec2 uCenter;
uniform float uFadeNear;
uniform float uFadeFar;
varying vec2 vWorld;

void main() {
  vec2 uv = (vWorld - uShoreRect.xy) / uShoreRect.zw;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float d = mix(1.0, texture2D(uShore, clamp(uv, 0.0, 1.0)).r, inside);
  vec3 color = mix(uShallow, uDeep, d);
  color = mix(color, uFoam, 1.0 - step(0.12, d));
  color = mix(color, uFogColor, smoothstep(uFadeNear, uFadeFar, distance(vWorld, uCenter)));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

function planeGeometry(kit: RendererKit, layout: LevelLayout, segments: number): BufferGeometry {
  const { width, height } = layout;
  return kit.geometries.get(`env:water|${width}x${height}|${segments}`, () => {
    const plane = new PlaneGeometry(WATER.size, WATER.size, segments, segments);
    plane.rotateX(-Math.PI / 2);
    plane.translate(width / 2, WATER.y, height / 2);
    return plane;
  });
}

/** One quad when the waves are off (low quality, reduced motion); the reduced grid at medium; the full one at high. */
const segmentsFor = (quality: QualityLevel, still: boolean): number =>
  !QUALITY_PRESETS[quality].waterWaves || still
    ? 1
    : quality === "high"
      ? WATER.segments
      : WATER.mediumSegments;
const waveAmpFor = (quality: QualityLevel, still: boolean): number =>
  QUALITY_PRESETS[quality].waterWaves && !still ? WATER.waveAmp : 0;

/**
 * The level's water: an 80 � 80 plane at y -0.25 centred on the grid, drawn by the shared `water:<levelId>` shader
 * (waves in the vertex shader, shallow-to-deep colour, toon caustics and foam from the shore field, a fade into the sky
 * colour towards the horizon). Unlit and shadowless. High draws the 160 � 160 grid, medium an 80 � 80 one. Low (no
 * `waterWaves`) is one quad with the cheap `water-flat:<levelId>` shader: the shore tint, a still foam line and the
 * horizon fade, no caustics. Under the kit's reduced motion the waves stop (one quad) and the caustics and foam hold
 * the frame of `WATER.stillTime`. The materials are library singletons: the latest water of a level sets their shore
 * texture. The water owns that texture; `dispose` releases it (geometry and materials belong to the kit). `material`
 * is the one in use. The mesh is marked with `markWaterPlane`, so the level leaves it out of its static stats.
 *
 * `toneMapped: false`: the horizon fade must end exactly on the scene's clear colour (the theme background), which the
 * renderer does not tone-map. The consequence: the water reads slightly brighter than lit, tone-mapped scenery of the
 * same colour, and its foam is the only pure white in the level.
 */
export function createWater(
  kit: RendererKit,
  layout: LevelLayout,
): { mesh: Mesh; readonly material: ShaderMaterial; dispose(): void } {
  const theme = THEMES[layout.levelId];
  const field = computeShoreField(layout);
  const texture: DataTexture = createShoreTexture(field);
  const colors = (): Record<string, { value: unknown }> => ({
    uDeep: { value: new Color(theme.ground) },
    uShallow: { value: new Color(theme.accentB) },
    uFoam: { value: new Color(PALETTE.white) },
    uFogColor: { value: new Color(theme.background) },
    uShore: { value: null },
    uShoreRect: { value: new Vector4() },
    uCenter: { value: new Vector2() },
    uFadeNear: { value: WATER.fadeNear },
    uFadeFar: { value: WATER.fadeFar },
  });
  const full = kit.materials.custom(
    `water:${layout.levelId}`,
    () =>
      new ShaderMaterial({
        uniforms: {
          ...colors(),
          uTime: kit.time,
          uMotion: { value: 1 },
          uStillTime: { value: WATER.stillTime },
          uWaveAmp: { value: 0 },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        lights: false,
        fog: false,
        toneMapped: false,
      }),
  );
  const flat = kit.materials.custom(
    `water-flat:${layout.levelId}`,
    () =>
      new ShaderMaterial({
        uniforms: colors(),
        vertexShader: FLAT_VERTEX,
        fragmentShader: FLAT_FRAGMENT,
        lights: false,
        fog: false,
        toneMapped: false,
      }),
  );
  for (const material of [full, flat]) {
    const u = material.uniforms;
    if (u["uShore"]) u["uShore"].value = texture;
    (u["uShoreRect"]?.value as Vector4).fromArray(shoreRect(field));
    (u["uCenter"]?.value as Vector2).set(layout.width / 2, layout.height / 2);
  }
  const u = full.uniforms;

  const mesh = new Mesh(planeGeometry(kit, layout, 1), full);
  mesh.name = "env-water";
  markWaterPlane(mesh);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  markDynamic(mesh);

  const apply = (): void => {
    const quality = kit.quality;
    const still = kit.reducedMotion;
    mesh.geometry = planeGeometry(kit, layout, segmentsFor(quality, still));
    mesh.material = QUALITY_PRESETS[quality].waterWaves ? full : flat;
    if (u["uWaveAmp"]) u["uWaveAmp"].value = waveAmpFor(quality, still);
    if (u["uMotion"]) u["uMotion"].value = still ? 0 : 1;
  };
  apply();
  const unsubscribes = [kit.onQualityChange(apply), kit.onReducedMotionChange(apply)];

  let disposed = false;
  return {
    mesh,
    get material() {
      return mesh.material as ShaderMaterial;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of unsubscribes) off();
      texture.dispose();
    },
  };
}
