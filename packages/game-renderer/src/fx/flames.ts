import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";
import { linearRgb } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { instancedMaterial } from "../materials.js";
import { PALETTE } from "../style/palette.js";
import { nextRandom } from "./stream.js";

/** A fire is this many tongues of flame: the tallest in the middle, the others in a loose ring round it. */
export const TONGUES = 5;
/** So many fires are drawn at once; more than that burn on without flames. */
export const MAX_FIRES = 64;

export const FLAME = {
  /** Heights above the foot, in tiles. */
  middle: 0.7,
  outer: [0.4, 0.6],
  ring: 0.18,
  /** Width of a tongue at its belly, against its height; the lower ones are stouter. */
  girth: [0.48, 0.6],
  /** Each tongue stretches by this share of its height and sways by this angle, once a period (seconds). */
  stretch: 0.15,
  sway: (8 * Math.PI) / 180,
  period: [0.11, 0.17],
  /** Seconds a fire takes to rise and to die down. */
  rise: 0.25,
  fall: 0.3,
} as const;

/** What sets one tongue apart: x, z, height, width, yaw, period, phase, axis of its sway (mostly z: from side to side). */
const FIELDS = 8;

/** The tongues of one fire. Made once when it starts; the frames only read it. */
export type FireShape = Float32Array;

/** Draws the shape of a fire from its loop's own random stream. */
export function fireShape(stream: Uint32Array): FireShape {
  const shape = new Float32Array(TONGUES * FIELDS);
  const between = (min: number, max: number): number => min + (max - min) * nextRandom(stream);
  const turn = nextRandom(stream) * Math.PI * 2;
  for (let i = 0; i < TONGUES; i += 1) {
    const middle = i === 0;
    const angle = turn + ((i - 1 + between(-0.18, 0.18)) / (TONGUES - 1)) * Math.PI * 2;
    const radius = middle ? 0 : FLAME.ring * between(0.85, 1.1);
    const height = middle ? FLAME.middle : between(FLAME.outer[0], FLAME.outer[1]);
    const o = i * FIELDS;
    shape[o] = Math.cos(angle) * radius;
    shape[o + 1] = Math.sin(angle) * radius;
    shape[o + 2] = height;
    shape[o + 3] = height * (middle ? FLAME.girth[0] : between(FLAME.girth[0], FLAME.girth[1]));
    // The tip of a tongue leans to its own +x: to its side of the fire and to the back, never at the camera, which
    // would see it end on, as a ball.
    const right = Math.cos(angle) >= 0;
    shape[o + 4] = right ? between(0, 0.9) : Math.PI - between(0, 0.9);
    shape[o + 5] = between(FLAME.period[0], FLAME.period[1]);
    shape[o + 6] = nextRandom(stream) * Math.PI * 2;
    shape[o + 7] = Math.PI / 2 + between(-0.6, 0.6);
  }
  return shape;
}

/** Rings and sides of a tongue: 144 triangles. */
const FINE = [9, 9] as const;
/**
 * The same tongue in 60 triangles. Once more than LEAN_FROM fires burn, all are drawn with it: at the size of the game
 * the outlines differ by two pixels at most in a 1280x720 window and three in a 1920x1080 one, and a kitchen full of fires stays within the triangles of a frame.
 */
const COARSE = [6, 6] as const;
export const LEAN_FROM = 8;
/** How far the tip leans to +x, against the height. */
const LEAN = 0.2;

/** Radius of the teardrop at height t: a round foot, a belly of 0.5 low down, sides that draw in to a long point. */
function teardrop(t: number): number {
  return 1.45 * Math.sqrt(t) * (1 - t) ** 1.3;
}

/** One tongue, 1 high and about 1 wide, its foot at the origin, coloured from foot to tip. */
export function tongueGeometry([RINGS, SIDES]: readonly [number, number] = FINE): BufferGeometry {
  const stops = [
    [0, linearRgb(PALETTE.fireFoot)],
    [0.3, linearRgb(PALETTE.fireFoot)],
    [0.64, linearRgb(PALETTE.fireBody)],
    [0.9, linearRgb(PALETTE.fireTip)],
    [1, linearRgb(PALETTE.fireTip)],
  ] as const;
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= RINGS; r += 1) {
    const t = r / RINGS;
    const radius = r === 0 || r === RINGS ? 0 : teardrop(t);
    const lean = LEAN * t * t;
    const k = Math.max(0, stops.findIndex(([at]) => at >= t) - 1);
    const [fromAt, from] = stops[k] ?? stops[0];
    const [toAt, to] = stops[k + 1] ?? stops[4];
    const mix = Math.min(1, Math.max(0, (t - fromAt) / (toAt - fromAt)));
    for (let s = 0; s < SIDES; s += 1) {
      const a = (s / SIDES) * Math.PI * 2;
      position.push(Math.cos(a) * radius + lean, t, Math.sin(a) * radius);
      for (let c = 0; c < 3; c += 1) color.push(from[c]! + (to[c]! - from[c]!) * mix);
      if (r === RINGS) continue;
      const below = r * SIDES + s;
      const beside = r * SIDES + ((s + 1) % SIDES);
      if (r > 0) index.push(below, below + SIDES, beside);
      if (r < RINGS - 1) index.push(beside, below + SIDES, beside + SIDES);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export interface Flames {
  readonly mesh: InstancedMesh;
  /** Starts a frame: no fire is drawn until `add` says so. */
  begin(): void;
  /**
   * One fire with its foot at `at`. `level` 0..1 is how far it has risen, `time` its own age in seconds. `still`
   * holds every tongue upright at its full height.
   */
  add(
    shape: FireShape,
    at: Vector3,
    scale: number,
    level: number,
    time: number,
    still: boolean,
  ): void;
  end(): void;
  dispose(): void;
}

const UP = new Vector3(0, 1, 0);
const AXIS = new Vector3();
const POSITION = new Vector3();
const SCALE = new Vector3();
const TURN = new Quaternion();
const TILT = new Quaternion();
const MATRIX = new Matrix4();

/**
 * Every flame of the kitchen, in one InstancedMesh. Nothing is allocated after this call.
 *
 * It uses the instanced variant of the unlit material without an instance colour, unlike the particle pools: every
 * flame has the same gradient, baked into its geometry, so a colour each would be a buffer of ones. That variant is a
 * shader program of its own, which only some kitchens use elsewhere; like the haze's it is compiled with the scene at
 * match start, as the empty mesh is in it from the first frame, so that a first fire waits for nothing.
 */
export function createFlames(kit: RendererKit): Flames {
  const fine = kit.geometries.get("fx:flame", () => tongueGeometry(FINE));
  const lean = kit.geometries.get("fx:flame-lean", () => tongueGeometry(COARSE));
  const mesh = new InstancedMesh(
    fine,
    instancedMaterial(kit.materials, kit.materials.unlit),
    MAX_FIRES * TONGUES,
  );
  mesh.name = "fx-flame";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  let next = 0;

  return {
    mesh,
    begin() {
      next = 0;
    },
    add(shape, at, scale, level, time, still) {
      if (next + TONGUES > mesh.instanceMatrix.count) return;
      for (let i = 0; i < TONGUES; i += 1) {
        const o = i * FIELDS;
        const phase = shape[o + 6] ?? 0;
        const swing = (time / (shape[o + 5] ?? 1)) * Math.PI * 2;
        // The strength of the flicker comes and goes, so that no tongue ticks like a clock.
        const strength = still ? 0 : 0.8 + 0.2 * Math.sin(swing * 0.137 + phase * 3);
        const stretch = 1 + FLAME.stretch * strength * Math.sin(swing + phase);
        const direction = shape[o + 7] ?? 0;
        AXIS.set(Math.cos(direction), 0, Math.sin(direction));
        TILT.setFromAxisAngle(AXIS, FLAME.sway * strength * Math.sin(swing + phase * 2.3));
        TURN.setFromAxisAngle(UP, shape[o + 4] ?? 0).premultiply(TILT);
        const width = ((shape[o + 3] ?? 0) * scale * level) / Math.sqrt(stretch);
        SCALE.set(width, (shape[o + 2] ?? 0) * scale * level * stretch, width);
        POSITION.set(at.x + (shape[o] ?? 0) * scale, at.y, at.z + (shape[o + 1] ?? 0) * scale);
        mesh.setMatrixAt(next, MATRIX.compose(POSITION, TURN, SCALE));
        next += 1;
      }
    },
    end() {
      // An empty kitchen uploads nothing.
      if (next > 0) mesh.instanceMatrix.needsUpdate = true;
      mesh.count = next;
      mesh.geometry = next > LEAN_FROM * TONGUES ? lean : fine;
    },
    dispose() {
      mesh.dispose();
    },
  };
}
