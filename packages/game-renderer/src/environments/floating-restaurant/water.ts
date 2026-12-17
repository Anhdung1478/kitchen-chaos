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
  segments: 160,
  waveAmp: 0.03,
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
  float t = uTime;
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

function planeGeometry(kit: RendererKit, layout: LevelLayout, segments: number): BufferGeometry {
  const { width, height } = layout;
  return kit.geometries.get(`env:water|${width}x${height}|${segments}`, () => {
    const plane = new PlaneGeometry(WATER.size, WATER.size, segments, segments);
    plane.rotateX(-Math.PI / 2);
    plane.translate(width / 2, WATER.y, height / 2);
    return plane;
  });
}

const segmentsFor = (quality: QualityLevel): number =>
  QUALITY_PRESETS[quality].waterWaves ? WATER.segments : 1;
const waveAmpFor = (quality: QualityLevel): number =>
  QUALITY_PRESETS[quality].waterWaves ? WATER.waveAmp : 0;

/**
 * The level's water: an 80 × 80 plane at y -0.25 centred on the grid, drawn by the shared `water:<levelId>` shader
 * (waves in the vertex shader, shallow-to-deep colour, toon caustics and foam from the shore field, a fade into the sky
 * colour towards the horizon). Unlit and shadowless. At a quality without `waterWaves` the plane is one quad and the
 * waves stop; the colours, caustics and foam stay. The material is a library singleton: the latest water of a level
 * sets its shore texture. The water owns that texture; `dispose` releases it (geometry and material belong to the kit).
 * The mesh is marked with `markWaterPlane`, so the level leaves it out of its static stats.
 *
 * `toneMapped: false`: the horizon fade must end exactly on the scene's clear colour (the theme background), which the
 * renderer does not tone-map. The consequence: the water reads slightly brighter than lit, tone-mapped scenery of the
 * same colour, and its foam is the only pure white in the level.
 */
export function createWater(
  kit: RendererKit,
  layout: LevelLayout,
): { mesh: Mesh; material: ShaderMaterial; dispose(): void } {
  const theme = THEMES[layout.levelId];
  const field = computeShoreField(layout);
  const texture: DataTexture = createShoreTexture(field);
  const material = kit.materials.custom(
    `water:${layout.levelId}`,
    () =>
      new ShaderMaterial({
        uniforms: {
          uTime: kit.time,
          uDeep: { value: new Color(theme.ground) },
          uShallow: { value: new Color(theme.accentB) },
          uFoam: { value: new Color(PALETTE.white) },
          uFogColor: { value: new Color(theme.background) },
          uShore: { value: null },
          uShoreRect: { value: new Vector4() },
          uWaveAmp: { value: 0 },
          uCenter: { value: new Vector2() },
          uFadeNear: { value: WATER.fadeNear },
          uFadeFar: { value: WATER.fadeFar },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        lights: false,
        fog: false,
        toneMapped: false,
      }),
  );
  const u = material.uniforms;
  if (u["uShore"]) u["uShore"].value = texture;
  (u["uShoreRect"]?.value as Vector4).fromArray(shoreRect(field));
  (u["uCenter"]?.value as Vector2).set(layout.width / 2, layout.height / 2);

  const mesh = new Mesh(planeGeometry(kit, layout, segmentsFor(kit.quality)), material);
  mesh.name = "env-water";
  markWaterPlane(mesh);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  markDynamic(mesh);

  const apply = (quality: QualityLevel): void => {
    mesh.geometry = planeGeometry(kit, layout, segmentsFor(quality));
    if (u["uWaveAmp"]) u["uWaveAmp"].value = waveAmpFor(quality);
  };
  apply(kit.quality);
  const unsubscribe = kit.onQualityChange(apply);

  let disposed = false;
  return {
    mesh,
    material,
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      texture.dispose();
    },
  };
}
