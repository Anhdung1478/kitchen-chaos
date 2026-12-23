import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector4 } from "three";
import type { RendererKit } from "../../kit.js";
import { markDynamic } from "../../meta.js";
import { QUALITY_PRESETS } from "../../scene/quality.js";
import type { LevelLayout } from "../../types.js";
import {
  computeShoreField,
  createShoreTexture,
  shoreRect,
} from "../floating-restaurant/shore-field.js";
import { markWaterPlane } from "../water-plane.js";
import { COLORS, THEME } from "./palette.js";

/** The lava: one quad at height `y`, how far out it cools, and where it ends in the dusk. */
export const LAVA = {
  size: 80,
  y: -0.3,
  /** Tiles outside the kitchen: bright up to `coolNear`, cooled to dark plates from `coolFar` on. */
  coolNear: 0,
  coolFar: 2.2,
  fadeNear: 12,
  fadeFar: 30,
  /** The time the plates hold still at under reduced motion. */
  stillTime: 3,
} as const;

const VERTEX = /* glsl */ `
varying vec2 vWorld;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** What both shaders share: the distance to the shore, and how far the lava has cooled and faded here. */
const COMMON = /* glsl */ `
uniform vec3 uSeam;
uniform vec3 uPlateA;
uniform vec3 uPlateB;
uniform vec3 uCoolA;
uniform vec3 uCoolB;
uniform vec3 uCoolSeam;
uniform vec3 uFar;
uniform sampler2D uShore;
uniform vec4 uShoreRect;
uniform vec2 uGrid;
uniform vec2 uCool;
uniform vec2 uFade;
varying vec2 vWorld;

// Tiles to the nearest rock, clamped at 1.
float shore() {
  vec2 uv = (vWorld - uShoreRect.xy) / uShoreRect.zw;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  return mix(1.0, texture2D(uShore, clamp(uv, 0.0, 1.0)).r, inside);
}
// 0 in the kitchen's own pools and against its walls, 1 out on the lake.
float cooled() {
  vec2 beyond = max(max(-vWorld, vWorld - uGrid), 0.0);
  return smoothstep(uCool.x, uCool.y, length(beyond));
}
vec3 faded(vec3 color) {
  return mix(color, uFar, smoothstep(uFade.x, uFade.y, distance(vWorld, uGrid * 0.5)));
}
`;

/** Plates (the cells of moving points) drifting over a bright melt: the wide seams between them glow. */
const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uMotion;
uniform float uStillTime;
${COMMON}
// Two numbers from 0 to 1 for a cell: its place along two skew lines, then each stretched by the other, twice.
vec2 scatter(vec2 cell) {
  vec2 dice = fract(vec2(dot(cell, vec2(0.618034, 0.414214)), dot(cell, vec2(0.732051, -0.236068))));
  dice = fract(dice * (29.7 + 53.3 * dice.yx) + dice.yx);
  return fract(dice * (29.7 + 53.3 * dice.yx) + dice.yx);
}

void main() {
  float t = mix(uStillTime, uTime, uMotion);
  vec2 p = vWorld * 1.05 + vec2(t * 0.07, t * 0.045);
  p += 0.12 * vec2(sin(p.y * 2.3 + t * 0.2), sin(p.x * 2.1 - t * 0.17));
  vec2 cell = floor(p);
  vec2 at = fract(p);
  float nearest = 8.0;
  float second = 8.0;
  float tone = 0.0;
  for (int j = -1; j <= 1; j += 1) {
    for (int i = -1; i <= 1; i += 1) {
      vec2 g = vec2(float(i), float(j));
      vec2 dice = scatter(cell + g);
      float d = length(g + 0.5 + 0.36 * sin(t * 0.3 + 6.2831 * dice) - at);
      if (d < nearest) {
        second = nearest;
        nearest = d;
        tone = dice.x;
      } else if (d < second) {
        second = d;
      }
    }
  }
  float gap = second - nearest;
  float cool = cooled();
  float seam = 1.0 - smoothstep(mix(0.06, 0.03, cool), mix(0.10, 0.07, cool), gap);
  float middle = smoothstep(0.24, 0.28, gap);
  vec3 plate = mix(mix(uPlateA, uPlateB, 0.35 * step(0.5, tone) + 0.65 * middle),
    mix(uCoolA, uCoolB, step(0.5, tone)), cool);
  vec3 color = mix(plate, mix(uSeam, uCoolSeam, cool), seam);
  // The melt shows along every shore, with a slowly wobbling edge.
  float edge = 0.07 + 0.02 * sin(t * 1.3 + (vWorld.x + vWorld.y) * 4.0);
  color = mix(color, uSeam, 1.0 - smoothstep(edge, edge + 0.03, shore()));
  gl_FragColor = vec4(faded(color), 1.0);
  #include <colorspace_fragment>
}
`;

/** Low quality: one flat colour with the bright line along the shores, cooling and fading outwards. Nothing moves. */
const FLAT_FRAGMENT = /* glsl */ `
${COMMON}
void main() {
  vec3 color = mix(uPlateA, uCoolA, cooled());
  color = mix(color, uSeam, 1.0 - step(0.08, shore()));
  gl_FragColor = vec4(faded(color), 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * The level's lava: a quad at y -0.3 round and under the kitchen, drawn like the floating restaurant's water by a
 * shared shader of its own: bright plates that drift in the kitchen's pools, cooled dark ones out on the lake, so that
 * the kitchen stays the brightest and calmest thing in the picture. All the motion is in the fragment shader, so it is
 * two triangles at every quality; low quality draws a flat colour. Reduced motion holds the plates still. Unlit and
 * not tone mapped (its far end is the scene's clear colour). The materials are library singletons: the latest lava of a
 * level sets their shore texture, which `dispose` releases.
 */
export function createLava(kit: RendererKit, layout: LevelLayout): { mesh: Mesh; dispose(): void } {
  const { width, height } = layout;
  const field = computeShoreField(layout);
  const texture = createShoreTexture(field);
  const uniforms = (): Record<string, { value: unknown }> => ({
    uSeam: { value: new Color(COLORS.lavaSeam) },
    uPlateA: { value: new Color(COLORS.lavaPlateA) },
    uPlateB: { value: new Color(COLORS.lavaPlateB) },
    uCoolA: { value: new Color(COLORS.coolPlateA) },
    uCoolB: { value: new Color(COLORS.coolPlateB) },
    uCoolSeam: { value: new Color(COLORS.coolSeam) },
    uFar: { value: new Color(THEME.background) },
    uShore: { value: null },
    uShoreRect: { value: new Vector4() },
    uGrid: { value: new Vector2() },
    uCool: { value: new Vector2(LAVA.coolNear, LAVA.coolFar) },
    uFade: { value: new Vector2(LAVA.fadeNear, LAVA.fadeFar) },
  });
  const flags = { vertexShader: VERTEX, lights: false, fog: false, toneMapped: false } as const;
  const moving = kit.materials.custom(
    "lava",
    () =>
      new ShaderMaterial({
        ...flags,
        uniforms: {
          ...uniforms(),
          uTime: kit.time,
          uMotion: { value: 1 },
          uStillTime: { value: LAVA.stillTime },
        },
        fragmentShader: FRAGMENT,
      }),
  );
  const flat = kit.materials.custom(
    "lava-flat",
    () => new ShaderMaterial({ ...flags, uniforms: uniforms(), fragmentShader: FLAT_FRAGMENT }),
  );
  for (const { uniforms: u } of [moving, flat]) {
    if (u["uShore"]) u["uShore"].value = texture;
    (u["uShoreRect"]?.value as Vector4).fromArray(shoreRect(field));
    (u["uGrid"]?.value as Vector2).set(width, height);
  }

  const mesh = new Mesh(
    kit.geometries.get(`env:volcano-rim|${width}x${height}|lava`, () =>
      new PlaneGeometry(LAVA.size, LAVA.size)
        .rotateX(-Math.PI / 2)
        .translate(width / 2, LAVA.y, height / 2),
    ),
    moving,
  );
  mesh.name = "env-lava";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  markWaterPlane(mesh);
  markDynamic(mesh);

  const apply = (): void => {
    mesh.material = QUALITY_PRESETS[kit.quality].waterWaves ? moving : flat;
    if (moving.uniforms["uMotion"]) moving.uniforms["uMotion"].value = kit.reducedMotion ? 0 : 1;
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
      texture.dispose();
    },
  };
}
