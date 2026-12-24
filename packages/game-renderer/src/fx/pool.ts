import {
  DynamicDrawUsage,
  type BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  type BufferGeometry,
  type Material,
} from "three";

/** One particle to spawn. The pool copies the fields, so a caller can reuse one object for every spawn. */
export interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds. A particle without a positive life is ignored. */
  life: number;
  /** Scale at 20 % of the life. */
  size: number;
  /** Scale at 65 % of the life, as a multiple of size. */
  grow: number;
  /** Added to vy per second (negative falls). */
  gravity: number;
  /** v *= exp(-drag·dt). */
  drag: number;
  /** Radians per second about an axis fixed at spawn; 0 keeps the particle upright. */
  spin: number;
  /** Linear-space instance colour, multiplied with the geometry's vertex colour. */
  r: number;
  g: number;
  b: number;
  /** Opacity at birth; read by a fading pool only. */
  alpha: number;
}

/**
 * A fixed number of particles drawn by one InstancedMesh. Particle state lives in structure-of-arrays typed arrays
 * sized at construction; nothing is allocated afterwards.
 */
export interface ParticlePool {
  readonly mesh: InstancedMesh;
  readonly capacity: number;
  readonly live: number;
  /** Takes the lowest free slot; when every slot is live, overwrites the oldest particle. */
  spawn(p: ParticleSpawn): void;
  /** Ages, integrates and kills particles, then writes their matrices. dt ≤ 0 (or NaN) changes nothing. */
  step(dt: number): void;
  clear(): void;
}

/** Share of the life spent growing from 0 to size. */
const GROW_IN = 0.2;
/** Share of the life at which the scale peaks at size·grow. */
const PEAK = 0.65;

/** Scale at life fraction f in a shrinking pool: 0 → size by 20 %, → size·grow by 65 %, → 0 at the end. */
export function sizeAt(f: number, size: number, grow: number): number {
  if (f <= 0 || f >= 1) return 0;
  if (f < GROW_IN) return size * (f / GROW_IN);
  if (f < PEAK) return size * (1 + (grow - 1) * ((f - GROW_IN) / (PEAK - GROW_IN)));
  return size * grow * (1 - (f - PEAK) / (1 - PEAK));
}

/** Scale at life fraction f in a fading pool: evenly from size to size·grow, at full size until it is gone. */
export function hazeSizeAt(f: number, size: number, grow: number): number {
  return f >= 1 ? 0 : size * (1 + (grow - 1) * Math.max(0, f));
}

interface UploadRange {
  start: number;
  count: number;
}

/**
 * Asks the renderer to upload the first `count` values of an attribute. The renderer clears the ranges once it has
 * uploaded them; until then a pending range only grows, so changes from several steps between two frames all reach
 * the GPU. The range object is the pool's own and is reused.
 */
function markDirty(attribute: BufferAttribute, range: UploadRange, count: number): void {
  if (attribute.updateRanges.length === 0 || attribute.updateRanges[0] !== range) {
    attribute.clearUpdateRanges();
    range.start = 0;
    range.count = count;
    attribute.updateRanges.push(range);
  } else if (count > range.count) {
    range.count = count;
  }
  attribute.needsUpdate = true;
}

/**
 * A pool's particles vanish by shrinking (opaque materials) or, with `fades`, by losing their opacity while they
 * grow. A fading pool writes each particle's opacity into the instance matrix, at row 4 of column 1 (always 0 in a
 * transform): its material must read it there and take it out (looks.ts, the haze).
 */
export function createParticlePool(
  geometry: BufferGeometry,
  material: Material,
  capacity: number,
  fades = false,
): ParticlePool {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError(
      `createParticlePool: capacity must be a positive integer, got ${capacity}`,
    );
  }
  const mesh = new InstancedMesh(geometry, material, capacity);
  const matrices = mesh.instanceMatrix.array as Float32Array;
  matrices.fill(0);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const colors = new Float32Array(capacity * 3).fill(1);
  mesh.instanceColor = new InstancedBufferAttribute(colors, 3);
  mesh.instanceColor.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const px = new Float32Array(capacity);
  const py = new Float32Array(capacity);
  const pz = new Float32Array(capacity);
  const vx = new Float32Array(capacity);
  const vy = new Float32Array(capacity);
  const vz = new Float32Array(capacity);
  const age = new Float32Array(capacity);
  const life = new Float32Array(capacity);
  const size = new Float32Array(capacity);
  const grow = new Float32Array(capacity);
  const gravity = new Float32Array(capacity);
  const drag = new Float32Array(capacity);
  const spin = new Float32Array(capacity);
  const alpha = new Float32Array(capacity);
  /** Spin axis (unit) and starting angle, derived from the spawn velocity so they need no randomness of their own. */
  const ax = new Float32Array(capacity);
  const ay = new Float32Array(capacity);
  const az = new Float32Array(capacity);
  const phase = new Float32Array(capacity);
  /** Spawn order, for "overwrite the oldest". Float64 counts exactly far beyond any session. */
  const order = new Float64Array(capacity);
  const alive = new Uint8Array(capacity);

  const matrixRange: UploadRange = { start: 0, count: 0 };
  const colorRange: UploadRange = { start: 0, count: 0 };
  let live = 0;
  let highest = -1;
  /** No slot below this index is free. */
  let firstFree = 0;
  let spawned = 0;

  const zero = (i: number): void => {
    matrices.fill(0, i * 16, i * 16 + 16);
  };

  /** Column-major translation · rotation(axis, angle) · uniform scale, as Matrix4.compose writes it. */
  const write = (i: number): void => {
    const o = i * 16;
    const f = (age[i] ?? 0) / (life[i] ?? 1);
    const s = (fades ? hazeSizeAt : sizeAt)(f, size[i] ?? 0, grow[i] ?? 1);
    const spinI = spin[i] ?? 0;
    let qx = 0;
    let qy = 0;
    let qz = 0;
    let qw = 1;
    if (spinI !== 0) {
      const half = 0.5 * ((phase[i] ?? 0) + spinI * (age[i] ?? 0));
      const sin = Math.sin(half);
      qx = (ax[i] ?? 0) * sin;
      qy = (ay[i] ?? 0) * sin;
      qz = (az[i] ?? 0) * sin;
      qw = Math.cos(half);
    }
    const x2 = qx + qx;
    const y2 = qy + qy;
    const z2 = qz + qz;
    const xx = qx * x2;
    const xy = qx * y2;
    const xz = qx * z2;
    const yy = qy * y2;
    const yz = qy * z2;
    const zz = qz * z2;
    const wx = qw * x2;
    const wy = qw * y2;
    const wz = qw * z2;
    matrices[o] = (1 - (yy + zz)) * s;
    matrices[o + 1] = (xy + wz) * s;
    matrices[o + 2] = (xz - wy) * s;
    matrices[o + 3] = fades ? (alpha[i] ?? 0) * Math.max(0, 1 - f) : 0;
    matrices[o + 4] = (xy - wz) * s;
    matrices[o + 5] = (1 - (xx + zz)) * s;
    matrices[o + 6] = (yz + wx) * s;
    matrices[o + 7] = 0;
    matrices[o + 8] = (xz + wy) * s;
    matrices[o + 9] = (yz - wx) * s;
    matrices[o + 10] = (1 - (xx + yy)) * s;
    matrices[o + 11] = 0;
    matrices[o + 12] = px[i] ?? 0;
    matrices[o + 13] = py[i] ?? 0;
    matrices[o + 14] = pz[i] ?? 0;
    matrices[o + 15] = 1;
  };

  const kill = (i: number): void => {
    alive[i] = 0;
    live -= 1;
    zero(i);
    if (i < firstFree) firstFree = i;
  };

  const slotForSpawn = (): number => {
    if (live < capacity) {
      for (let i = firstFree; i < capacity; i += 1) {
        if (alive[i] === 0) {
          firstFree = i + 1;
          return i;
        }
      }
    }
    let oldest = 0;
    for (let i = 1; i < capacity; i += 1) {
      if ((order[i] ?? 0) < (order[oldest] ?? 0)) oldest = i;
    }
    return oldest;
  };

  return {
    mesh,
    capacity,
    get live() {
      return live;
    },
    spawn(p) {
      if (!(p.life > 0)) return;
      const i = slotForSpawn();
      if (alive[i] === 0) {
        alive[i] = 1;
        live += 1;
      }
      order[i] = spawned;
      spawned += 1;
      px[i] = p.x;
      py[i] = p.y;
      pz[i] = p.z;
      vx[i] = p.vx;
      vy[i] = p.vy;
      vz[i] = p.vz;
      age[i] = 0;
      life[i] = p.life;
      size[i] = p.size;
      grow[i] = p.grow;
      gravity[i] = p.gravity;
      drag[i] = p.drag;
      spin[i] = p.spin;
      alpha[i] = p.alpha;
      // A tumble axis that differs from particle to particle without drawing randomness.
      const axisX = p.vz + 0.31;
      const axisY = 0.77 + 0.5 * Math.abs(p.vy);
      const axisZ = 0.53 - p.vx;
      const length = Math.hypot(axisX, axisY, axisZ);
      ax[i] = axisX / length;
      ay[i] = axisY / length;
      az[i] = axisZ / length;
      phase[i] = 3.1 * p.vx + 1.7 * p.vz + 0.9 * p.vy;
      colors[i * 3] = p.r;
      colors[i * 3 + 1] = p.g;
      colors[i * 3 + 2] = p.b;
      write(i);
      if (i > highest) {
        highest = i;
        mesh.count = highest + 1;
      }
      markDirty(mesh.instanceMatrix, matrixRange, (i + 1) * 16);
      if (mesh.instanceColor) markDirty(mesh.instanceColor, colorRange, (i + 1) * 3);
    },
    step(dt) {
      // Nothing was or is live: nothing changes, nothing to upload.
      if (!(dt > 0) || highest < 0) return;
      const previous = highest;
      let top = -1;
      for (let i = 0; i <= highest; i += 1) {
        if (alive[i] === 0) continue;
        const a = (age[i] ?? 0) + dt;
        age[i] = a;
        if (a >= (life[i] ?? 0)) {
          kill(i);
          continue;
        }
        // The exact solution of dv/dt = g - k·v over dt, so the path does not depend on the frame rate:
        // v ← g/k + (v - g/k)·e^(-k·dt), x ← x + (g/k)·dt + (v - g/k)·(1 - e^(-k·dt))/k; with k = 0, x ← x + v·dt + ½g·dt².
        const g = gravity[i] ?? 0;
        const k = drag[i] ?? 0;
        const vxi = vx[i] ?? 0;
        const vyi = vy[i] ?? 0;
        const vzi = vz[i] ?? 0;
        if (k * dt > 1e-6) {
          const damping = Math.exp(-k * dt);
          const reach = (1 - damping) / k;
          const terminal = g / k;
          px[i] = (px[i] ?? 0) + vxi * reach;
          py[i] = (py[i] ?? 0) + terminal * dt + (vyi - terminal) * reach;
          pz[i] = (pz[i] ?? 0) + vzi * reach;
          vx[i] = vxi * damping;
          vy[i] = terminal + (vyi - terminal) * damping;
          vz[i] = vzi * damping;
        } else {
          px[i] = (px[i] ?? 0) + vxi * dt;
          py[i] = (py[i] ?? 0) + (vyi + 0.5 * g * dt) * dt;
          pz[i] = (pz[i] ?? 0) + vzi * dt;
          vy[i] = vyi + g * dt;
        }
        write(i);
        top = i;
      }
      highest = top;
      mesh.count = highest + 1;
      // Up to the previous highest: slots that died this step must upload their zeros.
      markDirty(mesh.instanceMatrix, matrixRange, (previous + 1) * 16);
    },
    clear() {
      if (highest >= 0) markDirty(mesh.instanceMatrix, matrixRange, (highest + 1) * 16);
      matrices.fill(0);
      alive.fill(0);
      live = 0;
      highest = -1;
      firstFree = 0;
      mesh.count = 0;
    },
  };
}
