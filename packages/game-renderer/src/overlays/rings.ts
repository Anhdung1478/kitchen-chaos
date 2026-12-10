import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type BufferGeometry,
} from "three";
import type { RendererKit } from "../kit";
import { glsl } from "./glsl";
import { CHEF_STYLES, PALETTE, SLOT_COLOR_HEX } from "../style/palette";
import type { Vec3Like } from "../types";

export type RingKind = "chop" | "cook" | "wash" | "burn";
export interface RingState {
  /** 0..1. */
  readonly progress: number;
  readonly kind: RingKind;
}

/** Rings the pool holds. A request beyond it is ignored (see RingPool.set). */
export const RING_CAPACITY = 64;
/** The burn ring alternates its colour with white this many times a second. */
export const RING_FLASH_HZ = 4;
/** True while a flashing ring shows white at kit time `time`: the same rule as the fragment shader. */
export function ringFlashWhite(time: number): boolean {
  return time * RING_FLASH_HZ - Math.floor(time * RING_FLASH_HZ) >= 0.5;
}
/** World radius of a ring: the outer edge of the annulus. */
export const RING_RADIUS = 0.21;
/** World size of a ring (its full width). */
export const RING_SIZE = 0.42;

function lightened(hex: number, share: number): number {
  const channel = (shift: number): number => {
    const value = (hex >> shift) & 0xff;
    return Math.round(value + (255 - value) * share);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

export const RING_COLORS: Readonly<Record<RingKind, number>> = Object.freeze({
  chop: lightened(CHEF_STYLES.basil.uniform, 0.25),
  cook: SLOT_COLOR_HEX.sun,
  wash: SLOT_COLOR_HEX.sky,
  burn: PALETTE.warning,
});

export const RING_VERTEX = /* glsl */ `
attribute float aProgress;
attribute vec3 aColor;
attribute float aFlash;
varying vec2 vUv;
varying float vProgress;
varying vec3 vColor;
varying float vFlash;
void main() {
  vUv = uv;
  vProgress = aProgress;
  vColor = aColor;
  vFlash = aFlash;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

export const RING_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uTrack;
uniform vec3 uRim;
uniform vec3 uWhite;
varying vec2 vUv;
varying float vProgress;
varying vec3 vColor;
varying float vFlash;
const float TAU = 6.28318530718;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p);
  float aa = max(fwidth(r), 0.002);
  float alpha = (1.0 - smoothstep(0.5 - aa, 0.5, r)) * smoothstep(0.3, 0.3 + aa, r);
  if (alpha < 0.01) discard;
  float angle = atan(p.x, p.y);
  if (angle < 0.0) angle += TAU;
  vec3 fill = vColor;
  if (vFlash > 0.5 && fract(uTime * ${glsl(RING_FLASH_HZ)}) >= 0.5) fill = uWhite;
  vec3 colour = angle < vProgress * TAU ? fill : uTrack;
  float edge = min(0.5 - r, r - 0.3);
  colour = mix(uRim, colour, smoothstep(0.034, 0.05, edge));
  gl_FragColor = vec4(colour, alpha);
  #include <colorspace_fragment>
}
`;

function ringMaterial(kit: RendererKit): ShaderMaterial {
  return kit.materials.custom(
    "overlay-ring",
    () =>
      new ShaderMaterial({
        vertexShader: RING_VERTEX,
        fragmentShader: RING_FRAGMENT,
        uniforms: {
          uTime: kit.time,
          uTrack: { value: new Color(PALETTE.ink) },
          uRim: { value: new Color(PALETTE.white) },
          uWhite: { value: new Color(PALETTE.white) },
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
  );
}

const scratchMatrix = new Matrix4();
const scratchScale = new Vector3(RING_SIZE, RING_SIZE, RING_SIZE);
const scratchPosition = new Vector3();
const scratchColor = new Color();

/** The pool of camera-facing progress rings: one InstancedMesh, one draw call. */
export interface RingPool {
  readonly mesh: InstancedMesh;
  readonly count: number;
  /** Adds or updates. A new id when the pool is full is ignored (returns false): the game never crashes for a ring. */
  set(id: string, at: Vec3Like, state: RingState): boolean;
  has(id: string): boolean;
  remove(id: string): void;
  clear(): void;
  /** Writes the instance matrices: position plus the camera rotation. Allocates nothing. */
  update(cameraRotation: Quaternion): void;
  dispose(): void;
}

export function createRingPool(kit: RendererKit): RingPool {
  const base: BufferGeometry = kit.geometries.get(
    "overlay:ring-plane",
    () => new PlaneGeometry(1, 1),
  );
  // The instanced attributes live on a private copy: the cached geometry stays shared and untouched.
  const geometry = base.clone();
  const progress = new InstancedBufferAttribute(new Float32Array(RING_CAPACITY), 1);
  const color = new InstancedBufferAttribute(new Float32Array(RING_CAPACITY * 3), 3);
  const flash = new InstancedBufferAttribute(new Float32Array(RING_CAPACITY), 1);
  geometry.setAttribute("aProgress", progress);
  geometry.setAttribute("aColor", color);
  geometry.setAttribute("aFlash", flash);

  const mesh = new InstancedMesh(geometry, ringMaterial(kit), RING_CAPACITY);
  mesh.name = "overlay-rings";
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;

  const positions = new Float32Array(RING_CAPACITY * 3);
  const slots = new Map<string, number>();
  const ids: string[] = [];

  const lastRotation = new Quaternion();
  let dirty = true;
  const flag = (attribute: InstancedBufferAttribute): void => {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, ids.length * attribute.itemSize);
    attribute.needsUpdate = true;
  };

  const write = (slot: number, at: Vec3Like, state: RingState): void => {
    positions[slot * 3] = at.x;
    positions[slot * 3 + 1] = at.y;
    positions[slot * 3 + 2] = at.z;
    progress.setX(slot, Math.min(Math.max(state.progress, 0), 1));
    scratchColor.setHex(RING_COLORS[state.kind]);
    color.setXYZ(slot, scratchColor.r, scratchColor.g, scratchColor.b);
    flash.setX(slot, state.kind === "burn" ? 1 : 0);
    flag(progress);
    flag(color);
    flag(flash);
    dirty = true;
  };

  const remove = (id: string): void => {
    const slot = slots.get(id);
    if (slot === undefined) return;
    const last = ids.length - 1;
    const lastId = ids[last];
    if (lastId !== undefined && slot !== last) {
      // The last instance moves into the freed slot.
      positions.copyWithin(slot * 3, last * 3, last * 3 + 3);
      progress.setX(slot, progress.getX(last));
      color.setXYZ(slot, color.getX(last), color.getY(last), color.getZ(last));
      flash.setX(slot, flash.getX(last));
      ids[slot] = lastId;
      slots.set(lastId, slot);
    }
    ids.pop();
    slots.delete(id);
    mesh.count = ids.length;
    dirty = true;
    flag(progress);
    flag(color);
    flag(flash);
  };

  return {
    mesh,
    get count() {
      return ids.length;
    },
    has: (id) => slots.has(id),
    set(id, at, state) {
      let slot = slots.get(id);
      if (slot === undefined) {
        if (ids.length >= RING_CAPACITY) return false;
        slot = ids.length;
        ids.push(id);
        slots.set(id, slot);
        mesh.count = ids.length;
      }
      write(slot, at, state);
      return true;
    },
    remove,
    clear() {
      ids.length = 0;
      slots.clear();
      mesh.count = 0;
      dirty = true;
    },
    update(cameraRotation) {
      // Matrices change only when a ring or the camera rotation did: no upload otherwise.
      if (!dirty && lastRotation.equals(cameraRotation)) return;
      lastRotation.copy(cameraRotation);
      dirty = false;
      for (let i = 0; i < ids.length; i += 1) {
        scratchPosition.set(
          positions[i * 3] ?? 0,
          positions[i * 3 + 1] ?? 0,
          positions[i * 3 + 2] ?? 0,
        );
        scratchMatrix.compose(scratchPosition, cameraRotation, scratchScale);
        mesh.setMatrixAt(i, scratchMatrix);
      }
      flag(mesh.instanceMatrix);
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
    },
  };
}
