import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  CustomBlending,
  DstColorFactor,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  OneFactor,
  ShaderMaterial,
  Vector3,
} from "three";
import type { RendererKit } from "../kit";
import type { ColorValue } from "../types";
import { glsl } from "./glsl";

/** Lamp light on a kitchen: a round patch, brighter and warmer towards its middle. */
export interface LightPool {
  /** World x and z of the middle, and the radius, in tiles. */
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly color: ColorValue;
  /** Brightness in the middle, 0 to 1. */
  readonly strength: number;
  /** A fire's light: it flickers while this is true. */
  readonly burning?: () => boolean;
  /** Left out at low quality: each pool is paid for by the pixel. */
  readonly extra?: boolean;
}

export interface LightPools {
  /** Add to the scene with the level (identity transform). Two draw calls whatever the number of pools. */
  readonly root: Group;
  dispose(): void;
}

export const LIGHT_POOL = {
  segments: 32,
  /** Strength 1 lights what stands in the middle with 1 + `lift` times the light it had. */
  lift: 1.4,
  /** How far the lift is from the lamp's colour towards white, 0 to 1. */
  pale: 0.2,
  /** Strength 1 adds this much light to the floor, which is too dark for the lift to show on it. */
  wash: 0.08,
  /** Heights: the lift between the floor and a counter's top, so that neither is off centre; the wash on the floor. */
  liftY: 0.3,
  washY: 0.004,
  flicker: { hz: 6, depth: 0.08 },
} as const;

/** The factor on a fire's light at kit time `time`; `phase` (radians) keeps neighbouring fires out of step. */
export function firelight(time: number, phase: number): number {
  const { hz, depth } = LIGHT_POOL.flicker;
  return 1 + depth * Math.sin(2 * Math.PI * hz * time + phase);
}

/** For an InstancedMesh with instance colours: the light of each instance. */
export const LIGHT_VERTEX = /* glsl */ `
varying vec3 vLight;
varying vec2 vAt;
void main() {
  vLight = instanceColor;
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

/**
 * `falloff()`: the light at this pixel, from the middle to nothing at the rim. `shown()`: a colour as the frame holds
 * it, tone mapped, as display values on the screen and as linear light in the composer's buffer. Light is added as
 * shown(with) - shown(without), which brings a pool close to the same look at every quality. Not equal: the floor under
 * a lamp is a little cooler at High than at Medium.
 */
export const LIGHT_FALLOFF = /* glsl */ `
varying vec3 vLight;
varying vec2 vAt;
vec3 falloff() {
  float near = max(0.0, 1.0 - dot(vAt, vAt));
  return vLight * near * near;
}
vec3 shown(vec3 colour) {
  #ifdef TONE_MAPPING
  colour = toneMapping(colour);
  #endif
  return linearToOutputTexel(vec4(colour, 1.0)).rgb;
}
`;

/** Blended as frame + frame * colour: everything solid in the pool, food and chefs too, in its own colours, brighter. */
const LIFT = /* glsl */ `
${LIGHT_FALLOFF}
void main() {
  // Of a mid grey: the display's curve is close to a power, so the factor is about the same for every surface.
  const vec3 grey = vec3(0.2);
  // Paler than the lamp: a deep orange light would leave everything green or blue as dark as it was.
  vec3 light = falloff();
  light = ${glsl(LIGHT_POOL.lift)} * mix(light, vec3(max(light.r, max(light.g, light.b))), ${glsl(LIGHT_POOL.pale)});
  gl_FragColor = vec4(shown(grey * (1.0 + light)) / shown(grey) - 1.0, 1.0);
}
`;

/**
 * Blended as frame + colour, on the floor only: what the light adds to a floor of colour `uFloor`. Not tone mapped: the
 * neutral curve takes the smallest channel out of dark colours, which leaves of an amber light on a blue floor a pink.
 */
const WASH = /* glsl */ `
uniform vec3 uFloor;
${LIGHT_FALLOFF}
void main() {
  // Yellower than the lamp, against the blue of the floor.
  vec3 light = ${glsl(LIGHT_POOL.wash)} * falloff() * vec3(1.0, 1.18, 0.3);
  gl_FragColor = vec4((linearToOutputTexel(vec4(uFloor + light, 1.0)) - linearToOutputTexel(vec4(uFloor, 1.0))).rgb, 1.0);
}
`;

const COMMON = { vertexShader: LIGHT_VERTEX, transparent: true, depthWrite: false } as const;

function liftMaterial(kit: RendererKit): ShaderMaterial {
  return kit.materials.custom(
    "light-pool-lift",
    () =>
      new ShaderMaterial({
        ...COMMON,
        fragmentShader: LIFT,
        depthTest: false,
        blending: CustomBlending,
        blendSrc: DstColorFactor,
        blendDst: OneFactor,
      }),
  );
}

function washMaterial(kit: RendererKit, floor: Color): ShaderMaterial {
  return kit.materials.custom(
    `light-pool-wash|${floor.getHexString()}`,
    () =>
      new ShaderMaterial({
        ...COMMON,
        fragmentShader: WASH,
        uniforms: { uFloor: { value: floor } },
        blending: AdditiveBlending,
      }),
  );
}

/**
 * The pools of a kitchen's lamps, built like the contact shadows but adding light: flat discs drawn after everything
 * solid and before the contact shadows, no real light, no texture, no second pass over the scene. `floor` is about
 * the colour of the lit ground in the picture.
 */
export function createLightPools(
  kit: RendererKit,
  lamps: readonly LightPool[],
  floor: ColorValue,
): LightPools {
  // The extra ones last, so that low quality draws the first `always` only.
  const pools = [...lamps.filter((p) => !p.extra), ...lamps.filter((p) => p.extra)];
  const always = lamps.filter((p) => !p.extra).length;
  const root = new Group();
  root.name = "light-pools";
  root.matrixAutoUpdate = false;
  const geometry = kit.geometries.get(
    "overlay:light-pool",
    () => new CircleGeometry(1, LIGHT_POOL.segments),
  );
  // One set of colours for both draws.
  const light = new InstancedBufferAttribute(new Float32Array(pools.length * 3), 3);
  const color = new Color();
  const write = (i: number, factor: number): void => {
    const pool = pools[i];
    if (pool === undefined) return;
    color.set(pool.color).multiplyScalar(pool.strength * factor);
    light.setXYZ(i, color.r, color.g, color.b);
  };
  pools.forEach((_, i) => write(i, 1));

  const matrix = new Matrix4();
  const flat = new Matrix4().makeRotationX(-Math.PI / 2);
  const size = new Vector3();
  const meshes = (
    [
      ["light-pool-lift", liftMaterial(kit), LIGHT_POOL.liftY, -3],
      ["light-pool-wash", washMaterial(kit, new Color(floor)), LIGHT_POOL.washY, -2],
    ] as const
  ).map(([name, material, y, order]) => {
    const mesh = new InstancedMesh(geometry, material, pools.length);
    mesh.name = name;
    mesh.instanceColor = light;
    mesh.renderOrder = order;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData["noOutline"] = true;
    pools.forEach(({ x, z, radius }, i) => {
      matrix
        .copy(flat)
        .scale(size.set(radius, radius, 1))
        .setPosition(x, y, z);
      mesh.setMatrixAt(i, matrix);
    });
    // It lies all over the kitchen and never moves: nothing to cull and no matrix to work out again.
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    return mesh;
  });

  let drawn = pools.length;
  const show = (): void => {
    drawn = kit.quality === "low" ? always : pools.length;
    for (const mesh of meshes) mesh.count = drawn;
  };
  show();
  const stopFollowing = kit.onQualityChange(show);

  const fires = pools.flatMap(({ burning }, i) => (burning ? [{ i, burning, moved: false }] : []));
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    untrack();
    stopFollowing();
    root.removeFromParent();
    for (const mesh of meshes) mesh.dispose();
  };
  const untrack = kit.own({
    update() {
      let changed = false;
      for (const fire of fires) {
        const moves = fire.i < drawn && !kit.reducedMotion && fire.burning();
        if (moves) write(fire.i, firelight(kit.time.value, fire.i * 2.4));
        else if (fire.moved) write(fire.i, 1);
        changed ||= moves || fire.moved;
        fire.moved = moves;
      }
      if (changed) light.needsUpdate = true;
    },
    dispose,
  });
  return { root, dispose };
}
