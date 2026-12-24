import { Color, Group, Quaternion, Vector3, type Object3D } from "three";
import type { IngredientId } from "../keys.js";
import type { RendererKit } from "../kit.js";
import { getModelMeta } from "../meta.js";
import { createPrng } from "../prng.js";
import { QUALITY_PRESETS } from "../scene/quality.js";
import { FOOD } from "../style/palette.js";
import type { ColorValue, Vec3Like } from "../types.js";
import {
  BURSTS,
  DEFAULT_FLECK_COLOR,
  FX_BURST_KINDS,
  FX_LOOP_KINDS,
  LOOPS,
  PARTICLE_LOOKS,
  LOOK_CAPACITY,
  QUALITY_FLOOR,
  type EmitterSpec,
  type FxBurstKind,
  type FxLoopKind,
  type ParticleLook,
} from "./kinds.js";
import { createSmokeWisp } from "../props/smoke-wisp.js";
import { createFlames, fireShape, FLAME, type FireShape } from "./flames.js";
import { lookGeometry, lookMaterial } from "./looks.js";
import { instancedMaterial } from "../materials.js";
import { createParticlePool, type ParticlePool, type ParticleSpawn } from "./pool.js";
import { finishHash, hashNumber, hashWord, nextRandom, seedStream } from "./stream.js";

export interface FxOptions {
  /** chopFlecks only: the colour of the flecks (default PALETTE.cream). */
  readonly color?: ColorValue;
  /** Multiplies every size, distance, speed and acceleration of the effect; timings stay. Default 1. */
  readonly scale?: number;
  /**
   * extinguisherSpray only: the direction of the spray (default +z). Need not be unit length. On a loop that follows
   * an object it is in that object's local space (it turns with the object); otherwise it is in world space.
   */
  readonly direction?: Vec3Like;
}

export interface FxLoopHandle {
  readonly kind: FxLoopKind;
  readonly active: boolean;
  /** Emits from this point from now on; a loop that followed an object stops following it. */
  setPosition(position: Vec3Like): void;
  setDirection(direction: Vec3Like): void;
  /** 0..1, scales the emission rate. A fire's flames keep their size; they go out at 0. */
  setIntensity(intensity: number): void;
  /** Stops emitting; live particles finish and flames die down. Idempotent. */
  stop(): void;
}

export interface FxStats {
  readonly live: number;
  readonly capacity: number;
  readonly drawCalls: number;
}

export interface FxSystem {
  /** Add once to the scene. */
  readonly root: Group;
  burst(kind: FxBurstKind, at: Vec3Like, options?: FxOptions): void;
  /**
   * Given an Object3D, follows its anchors.fx (or its origin) through its world matrix: position, rotation and scale.
   * - A followed object emits only while it is in a Scene. A loop on an object that never joins a scene emits
   *   nothing and lives until stopped.
   * - Once the object has been in a scene and leaves it, the loop stops for good: a model swap (remove, then add a
   *   new object) needs a new loop.
   * - The object's world matrix is read during kit.update: create the fx system after the rigs that move the
   *   objects it follows (the kit updates resources in creation order), or update those rigs first.
   * - Each update advances at most FX_MAX_DT (0.1 s), so below 10 fps effects run slower than real time.
   */
  loop(kind: FxLoopKind, at: Vec3Like | Object3D, options?: FxOptions): FxLoopHandle;
  /** Removes every particle and stops every loop. */
  clear(): void;
  stats(): FxStats;
  dispose(): void;
}

/** The longest step an update takes: a tab back from the background (dt of seconds) must not burst or explode. */
export const FX_MAX_DT = 0.1;
/** Effects started in one update with exactly the same kind, place and time; more still work, they just repeat. */
const MAX_STARTS_PER_UPDATE = 64;

const SPAWN: ParticleSpawn = {
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  life: 1,
  size: 0,
  grow: 1,
  gravity: 0,
  drag: 0,
  spin: 0,
  r: 1,
  g: 1,
  b: 1,
  alpha: 1,
};
const ORIGIN = new Vector3();
const OFFSET = new Vector3();
const ROTATION = new Quaternion();
const SCRATCH_COLOR = new Color();
/** The emission frame of the particle being spawned: unit direction d and two unit vectors across it. */
const DIR = new Vector3();
const ACROSS_A = new Vector3();
const ACROSS_B = new Vector3();
const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
const DEFAULT_DIRECTION: Vec3Like = { x: 0, y: 0, z: 1 };

/** Draws one value of [min, max] (one draw even when min = max, so the sequence never depends on the values). */
function between(state: Uint32Array, min: number, max: number): number {
  return min + (max - min) * nextRandom(state);
}

/** Sets DIR, ACROSS_A and ACROSS_B from a direction (any length; zero falls back to +z). */
function setFrame(direction: Vec3Like): void {
  DIR.set(direction.x, direction.y, direction.z);
  if (!(DIR.lengthSq() > 1e-12) || !Number.isFinite(DIR.lengthSq())) DIR.set(0, 0, 1);
  DIR.normalize();
  ACROSS_A.crossVectors(DIR, Math.abs(DIR.y) < 0.9 ? UP : SIDE).normalize();
  ACROSS_B.crossVectors(DIR, ACROSS_A);
}

/**
 * Fills SPAWN with particle `index` of `total` from an emitter, drawing from `state`. Every particle makes the same
 * eleven draws, so the stream stays in step whatever the spec.
 */
function fill(
  spec: EmitterSpec,
  index: number,
  total: number,
  ringPhase: number,
  state: Uint32Array,
  origin: Vector3,
  scale: number,
  tint: Float32Array,
): void {
  const halfWidth = spec.jitter + spec.wide;
  const jx = between(state, -halfWidth, halfWidth);
  const jz = between(state, -spec.jitter, spec.jitter);
  const azimuthDraw = nextRandom(state) * Math.PI * 2;
  const outward = between(state, spec.outward[0], spec.outward[1]);
  const sx = between(state, -spec.spread, spec.spread);
  const sz = between(state, -spec.spread, spec.spread);
  const vy = between(state, spec.vy[0], spec.vy[1]);
  const coneCos = nextRandom(state);
  const size = between(state, spec.size[0], spec.size[1]);
  const life = between(state, spec.life[0], spec.life[1]);
  const pick = nextRandom(state);

  // The first half of the draw's turn is the arc on the right, the second the one on the left.
  const turn = azimuthDraw / Math.PI;
  const left = turn >= 1;
  const [from, to] = spec.arc;
  const rimAngle = ((from + (to - from) * (left ? turn - 1 : turn)) * Math.PI) / 180;
  const across = spec.rim * Math.cos(rimAngle) * (left ? -1 : 1);
  SPAWN.x = origin.x + (jx + across) * scale;
  SPAWN.y = origin.y + spec.lift * scale;
  SPAWN.z = origin.z + (jz - spec.back - spec.rim * Math.sin(rimAngle)) * scale;
  if (spec.cone !== null) {
    // Uniform over the cone's cap: cos θ uniform in [cos half, 1], azimuth uniform.
    const cos = 1 - coneCos * (1 - Math.cos(spec.cone.halfAngle));
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const ca = Math.cos(azimuthDraw) * sin;
    const sa = Math.sin(azimuthDraw) * sin;
    const speed = spec.cone.speed * scale;
    SPAWN.vx = (DIR.x * cos + ACROSS_A.x * ca + ACROSS_B.x * sa) * speed + sx * scale;
    SPAWN.vy = (DIR.y * cos + ACROSS_A.y * ca + ACROSS_B.y * sa) * speed + vy * scale;
    SPAWN.vz = (DIR.z * cos + ACROSS_A.z * ca + ACROSS_B.z * sa) * speed + sz * scale;
  } else {
    const azimuth = spec.ring ? ringPhase + (index / total) * Math.PI * 2 : azimuthDraw;
    SPAWN.vx = (Math.cos(azimuth) * outward + sx) * scale;
    SPAWN.vy = vy * scale;
    SPAWN.vz = (Math.sin(azimuth) * outward + sz + spec.forward) * scale;
  }
  SPAWN.life = life;
  SPAWN.size = size * scale;
  SPAWN.grow = spec.grow;
  SPAWN.gravity = spec.gravity * scale;
  SPAWN.drag = spec.drag;
  SPAWN.spin = spec.spin;
  SPAWN.alpha = spec.alpha;
  const colours = spec.rgb ?? tint;
  const c = Math.min(Math.floor(pick * (colours.length / 3)), colours.length / 3 - 1) * 3;
  SPAWN.r = colours[c] ?? 1;
  SPAWN.g = colours[c + 1] ?? 1;
  SPAWN.b = colours[c + 2] ?? 1;
}

interface LoopState {
  readonly kind: FxLoopKind;
  readonly specs: readonly EmitterSpec[];
  readonly handle: FxLoopHandle;
  active: boolean;
  follow: Object3D | null;
  /** The followed object has been in a scene. */
  attached: boolean;
  readonly position: Vector3;
  readonly direction: Vector3;
  intensity: number;
  readonly scale: number;
  /** The lowest particle scale this kind runs at, whatever the quality. */
  readonly minScale: number;
  readonly stream: Uint32Array;
  /** Fractional particles owed, per emitter. */
  readonly owed: Float64Array;
  /** The flames of a fire; null for every other kind. They stand as long as the loop runs. */
  readonly fire: Fire | null;
}

interface Fire {
  readonly shape: FireShape;
  /** Seconds since it started. */
  age: number;
  /** 0..1: how far it has risen, or has yet to die down once its loop has stopped. */
  level: number;
  /** Where it was seen last: it dies down there after what it follows is gone. */
  readonly at: Vector3;
}

function isObject3D(value: Vec3Like | Object3D): value is Object3D {
  return "isObject3D" in value && value.isObject3D;
}

function inScene(object: Object3D): boolean {
  let top = object;
  while (top.parent !== null) top = top.parent;
  return (top as Object3D & { readonly isScene?: boolean }).isScene === true;
}

/** The validated scale option. */
function scaleOf(options: FxOptions | undefined): number {
  const scale = options?.scale ?? 1;
  return scale > 0 && Number.isFinite(scale) ? scale : 1;
}

const finite = (v: Vec3Like): boolean =>
  Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

/**
 * The particle effects: six pooled InstancedMeshes (one per look) and one of flames under `root` (and a hidden wisp that
 * is never drawn), so at most seven draw calls, driven by `kit.update`. Nothing is allocated per particle or per frame;
 * `loop` allocates its handle once.
 *
 * Determinism: the system's salt is the first draw of `createPrng(options.seed ?? 1)`. Each burst and each loop draws
 * from its own mulberry32 stream (the same algorithm), seeded by a hash of the salt, the kind, the start point and the
 * system's own clock (the sum of the clamped dts it was given), plus a counter that separates identical starts in one
 * update. So the same seed and the same calls give the same buffers bit for bit, and an effect's particles do not
 * depend on what else is alive (only their pool slots do).
 */
export function createFxSystem(kit: RendererKit, options?: { readonly seed?: number }): FxSystem {
  const salt = Math.floor(createPrng(options?.seed ?? 1)() * 4294967296);
  const root = new Group();
  root.name = "fx";
  const pools = {} as Record<ParticleLook, ParticlePool>;
  for (const look of PARTICLE_LOOKS) {
    const pool = createParticlePool(
      lookGeometry(kit, look),
      instancedMaterial(kit.materials, lookMaterial(kit, look), true),
      LOOK_CAPACITY[look],
      look === "haze",
    );
    pool.mesh.name = `fx-${look}`;
    pools[look] = pool;
    root.add(pool.mesh);
  }
  const poolList = PARTICLE_LOOKS.map((look) => pools[look]);
  const flames = createFlames(kit);
  root.add(flames.mesh);
  // Burnt food smokes with a shader of its own (props/smoke-wisp.ts), and no burnt model is there when a match starts.
  // One wisp, never shown, so that the shader is compiled with the scene and not when the first food burns.
  const wisp = createSmokeWisp(kit.materials, kit.geometries);
  wisp.visible = false;
  root.add(wisp);
  const capacity = poolList.reduce(
    (sum, pool) => sum + pool.capacity,
    flames.mesh.instanceMatrix.count,
  );

  let particleScale = QUALITY_PRESETS[kit.quality].particleScale;
  let disposed = false;
  let clock = 0;
  const loops: LoopState[] = [];
  const burstStream = new Uint32Array(1);
  const fleckTint = new Float32Array(3);
  /** Start keys seen in the current update, to tell identical starts apart. */
  const starts = new Uint32Array(MAX_STARTS_PER_UPDATE);
  let startCount = 0;

  /** The seed of a new effect: what, where, when, and how many identical starts came before it in this update. */
  const effectSeed = (family: number, kind: number, at: Vec3Like): number => {
    let h = hashWord(salt, family * 64 + kind);
    h = hashNumber(h, at.x);
    h = hashNumber(h, at.y);
    h = hashNumber(h, at.z);
    h = hashNumber(h, clock);
    const key = finishHash(h);
    let repeats = 0;
    const seen = Math.min(startCount, MAX_STARTS_PER_UPDATE);
    for (let i = 0; i < seen; i += 1) if (starts[i] === key) repeats += 1;
    starts[startCount % MAX_STARTS_PER_UPDATE] = key;
    startCount += 1;
    return finishHash(hashWord(key, repeats));
  };

  /** Resolves a loop's emission point into ORIGIN; false when it must not emit now. */
  const emissionPoint = (loop: LoopState): boolean => {
    const follow = loop.follow;
    if (follow === null) {
      ORIGIN.copy(loop.position);
      OFFSET.copy(loop.direction);
      return true;
    }
    if (!inScene(follow)) {
      if (loop.attached) loop.active = false;
      return false;
    }
    loop.attached = true;
    // Position, rotation and scale in one call: a carried pot drawn at 65 % puts its anchor 65 % as far out.
    const fx = getModelMeta(follow)?.anchors.fx;
    if (fx !== undefined) ORIGIN.set(fx[0], fx[1], fx[2]);
    else ORIGIN.set(0, 0, 0);
    follow.localToWorld(ORIGIN);
    // The direction is in the followed object's space, so a spray turns with the chef that carries it.
    follow.getWorldQuaternion(ROTATION);
    OFFSET.copy(loop.direction).applyQuaternion(ROTATION);
    return true;
  };

  const emitLoop = (loop: LoopState, dt: number): void => {
    if (!emissionPoint(loop)) return;
    loop.fire?.at.copy(ORIGIN);
    setFrame(OFFSET);
    const rate = loop.intensity * Math.max(particleScale, loop.minScale) * dt;
    for (let e = 0; e < loop.specs.length; e += 1) {
      const spec = loop.specs[e];
      if (spec === undefined || (spec.lively && kit.reducedMotion)) continue;
      let owed = (loop.owed[e] ?? 0) + spec.count * rate;
      const pool = pools[spec.look];
      // The epsilon keeps a rate that sums to a whole number per second (0.1 × 10) from losing a particle to rounding.
      while (owed >= 1 - 1e-9) {
        owed -= 1;
        fill(spec, 0, 1, 0, loop.stream, ORIGIN, loop.scale, fleckTint);
        pool.spawn(SPAWN);
      }
      loop.owed[e] = owed;
    }
  };

  /** Raises or lowers a fire by `step` seconds and draws it. */
  const burn = (loop: LoopState, fire: Fire, step: number): void => {
    // Not yet where it is to burn, or told to burn at nothing.
    const lit = loop.active && loop.intensity > 0 && (loop.follow === null || loop.attached);
    fire.level = lit
      ? Math.min(1, fire.level + step / FLAME.rise)
      : Math.max(0, fire.level - step / FLAME.fall);
    fire.age += step;
    if (fire.level > 0)
      flames.add(fire.shape, fire.at, loop.scale, fire.level, fire.age, kit.reducedMotion);
  };

  const update = (dt: number): void => {
    if (disposed || !(dt > 0)) return;
    const step = Math.min(dt, FX_MAX_DT);
    clock += step;
    startCount = 0;
    // Index loops throughout: no iterator objects per frame.
    flames.begin();
    for (let i = 0; i < loops.length; i += 1) {
      const loop = loops[i];
      if (loop === undefined) continue;
      if (loop.active) emitLoop(loop, step);
      if (loop.fire !== null) burn(loop, loop.fire, step);
    }
    flames.end();
    for (let i = 0; i < poolList.length; i += 1) poolList[i]?.step(step);
    // Drop stopped loops in place; a fire goes once it has died down.
    let kept = 0;
    for (let i = 0; i < loops.length; i += 1) {
      const loop = loops[i];
      if (loop === undefined) continue;
      if (loop.active || (loop.fire?.level ?? 0) > 0) loops[kept++] = loop;
    }
    loops.length = kept;
  };

  const untrack = kit.own({
    update: (dt) => update(dt),
    dispose: () => system.dispose(),
  });
  const unsubscribe = kit.onQualityChange((quality) => {
    particleScale = QUALITY_PRESETS[quality].particleScale;
  });

  const stopAll = (): void => {
    for (const loop of loops) loop.active = false;
    loops.length = 0;
    flames.begin();
    flames.end();
  };

  const system: FxSystem = {
    root,
    burst(kind, at, burstOptions) {
      if (disposed || !finite(at)) return;
      const specs = BURSTS[kind];
      const floor = QUALITY_FLOOR[kind] ?? 0;
      seedStream(burstStream, effectSeed(0, FX_BURST_KINDS.indexOf(kind), at));
      const scale = scaleOf(burstOptions);
      SCRATCH_COLOR.setHex(burstOptions?.color ?? DEFAULT_FLECK_COLOR);
      fleckTint[0] = SCRATCH_COLOR.r;
      fleckTint[1] = SCRATCH_COLOR.g;
      fleckTint[2] = SCRATCH_COLOR.b;
      setFrame(burstOptions?.direction ?? DEFAULT_DIRECTION);
      ORIGIN.set(at.x, at.y, at.z);
      for (let e = 0; e < specs.length; e += 1) {
        const spec = specs[e];
        if (spec === undefined) continue;
        const pool = pools[spec.look];
        const count = Math.min(
          Math.max(1, Math.round(spec.count * Math.max(particleScale, floor))),
          pool.capacity,
        );
        const ringPhase = nextRandom(burstStream) * Math.PI * 2;
        for (let i = 0; i < count; i += 1) {
          fill(spec, i, count, ringPhase, burstStream, ORIGIN, scale, fleckTint);
          pool.spawn(SPAWN);
        }
      }
    },
    loop(kind, at, loopOptions) {
      const follow = isObject3D(at) ? at : null;
      const position = new Vector3();
      if (isObject3D(at)) {
        if (inScene(at)) at.getWorldPosition(position);
      } else if (finite(at)) {
        position.set(at.x, at.y, at.z);
      }
      const direction = new Vector3();
      const d = loopOptions?.direction ?? DEFAULT_DIRECTION;
      if (finite(d)) direction.set(d.x, d.y, d.z);
      const stream = new Uint32Array(1);
      if (!disposed) {
        seedStream(stream, effectSeed(1, FX_LOOP_KINDS.indexOf(kind), position));
      }
      const state: LoopState = {
        kind,
        specs: LOOPS[kind],
        active: !disposed,
        follow,
        attached: false,
        position,
        direction,
        intensity: 1,
        scale: scaleOf(loopOptions),
        minScale: QUALITY_FLOOR[kind] ?? 0,
        stream,
        owed: new Float64Array(LOOPS[kind].length),
        fire:
          kind === "flames"
            ? { shape: fireShape(stream), age: 0, level: 0, at: position.clone() }
            : null,
        handle: {
          kind,
          get active() {
            return state.active;
          },
          setPosition(p) {
            if (!finite(p)) return;
            state.position.set(p.x, p.y, p.z);
            state.follow = null;
          },
          setDirection(p) {
            if (finite(p)) state.direction.set(p.x, p.y, p.z);
          },
          setIntensity(intensity) {
            state.intensity = intensity > 0 ? Math.min(intensity, 1) : 0;
          },
          stop() {
            state.active = false;
          },
        },
      };
      if (!disposed) loops.push(state);
      return state.handle;
    },
    clear() {
      stopAll();
      for (const pool of poolList) pool.clear();
    },
    stats() {
      let live = flames.mesh.count;
      for (const pool of poolList) live += pool.live;
      return { live, capacity, drawCalls: poolList.length + 1 };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      system.clear();
      root.removeFromParent();
      for (const pool of poolList) {
        root.remove(pool.mesh);
        pool.mesh.dispose();
      }
      root.remove(flames.mesh);
      flames.dispose();
      unsubscribe();
      untrack();
    },
  };
  return system;
}

/** The colour of chop flecks for an ingredient: its cut flesh where it has one, else its raw colour. */
export function fxColorFor(ingredient: IngredientId): ColorValue {
  const food: { readonly raw: ColorValue; readonly flesh?: ColorValue } = FOOD[ingredient];
  return food.flesh ?? food.raw;
}
