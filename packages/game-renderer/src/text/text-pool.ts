import {
  CapsuleGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type BufferGeometry,
} from "three";
import type { RendererKit } from "../kit";
import { PALETTE } from "../style/palette";
import { CAP_HEIGHT, STROKE_THICKNESS } from "./glyphs";
import { createStrokeBuffer, writeStrokeText } from "./layout";

/** Stroke instances each of the two meshes holds. */
export const TEXT_STROKE_CAPACITY = 768;
/** Texts (a pop-up, the countdown, a gallery line) alive at once. */
export const TEXT_ITEM_CAPACITY = 24;
/** Strokes one text can hold: room for a countdown word of about 19 letters with marks. */
export const TEXT_ITEM_STROKES = 192;
/** The dark backing is this much thicker than the stroke in front of it. */
export const TEXT_BACKING_SCALE = 1.6;
/** The backing sits this far behind the stroke, along the view direction. */
export const TEXT_BACKING_OFFSET = 0.03;
/**
 * Above the rings (20) and the badges (21), which do not test depth: the backing is drawn first, then the strokes, so a
 * stroke is never covered by the backing of another text.
 */
export const TEXT_BACKING_RENDER_ORDER = 22;
export const TEXT_FRONT_RENDER_ORDER = 23;
/** A text scaled below this is not drawn. */
const MIN_SCALE = 0.0005;

export const TEXT_VERTEX = /* glsl */ `
attribute vec3 aColor;
varying vec3 vColor;
void main() {
  vColor = aColor;
  // The capsule is 1 straight and radius 0.5 and the instance matrix stretches it along Y, which would stretch the
  // caps too: move the cap vertices back by the ratio of thickness to length so the caps stay round.
  float thickness = length(instanceMatrix[0].xyz);
  float stroke = max(length(instanceMatrix[1].xyz), 0.0001);
  float straight = clamp(position.y, -0.5, 0.5);
  vec3 shaped = vec3(position.x, straight + (position.y - straight) * (thickness / stroke), position.z);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(shaped, 1.0);
}
`;

export const TEXT_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

function textMaterial(kit: RendererKit): ShaderMaterial {
  return kit.materials.custom(
    "text-stroke",
    () =>
      new ShaderMaterial({
        vertexShader: TEXT_VERTEX,
        fragmentShader: TEXT_FRAGMENT,
        // Transparent only to join the pass the rings and badges are drawn in, where render order puts text last.
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
  );
}

/** Where a text is and how it is drawn this frame. */
export interface TextPose {
  x: number;
  y: number;
  z: number;
  /** Uniform; 1 is the size the lines were added at. */
  scale: number;
  /** Radians about the view direction. */
  roll: number;
}

/**
 * The strokes of every live text, drawn as two instanced meshes (the dark backing, then the colour strokes in front).
 * Each text is one or more lines laid out once when added, in world units around the text's own origin; moving,
 * scaling and rolling it afterwards is a pose change.
 */
export interface TextPool {
  readonly back: InstancedMesh;
  readonly front: InstancedMesh;
  /** Live strokes (instances in each mesh once updated). */
  readonly count: number;
  /** Live texts. */
  readonly items: number;
  /** Why the last addLine returned false: the pool's strokes ran out, or the slot's; "none" if it did not fail. */
  readonly lastReject: "none" | "pool" | "slot";
  /** Strokes a slot holds now. */
  strokesOf(slot: number): number;
  /** Claims a text slot and returns its number, or -1 when all TEXT_ITEM_CAPACITY are in use. */
  open(): number;
  /**
   * Adds a line of text to an open slot, `capHeight` world units tall, centred at (x, y) from the slot's origin.
   * Returns false, leaving the slot as it was, when the pool or the slot has no room for all of it; a line over the
   * slot's TEXT_ITEM_STROKES is kept up to the last whole glyph that fits (and also returns false).
   */
  addLine(
    slot: number,
    text: string,
    capHeight: number,
    color: number,
    x: number,
    y: number,
  ): boolean;
  setPose(slot: number, x: number, y: number, z: number, scale: number, roll: number): void;
  release(slot: number): void;
  clear(): void;
  /** Writes the instances; allocates nothing. Uploads only what changed, only the live range. */
  update(cameraRotation: Quaternion): void;
  dispose(): void;
}

const GEOMETRY_STRIDE = 5; // x1, y1, x2, y2, thickness

export function createTextPool(kit: RendererKit): TextPool {
  const base: BufferGeometry = kit.geometries.get(
    "text:capsule",
    () => new CapsuleGeometry(0.5, 1, 3, 8),
  );
  const material = textMaterial(kit);

  const makeMesh = (name: string, order: number, colors: Float32Array) => {
    // The per-instance colour lives on a private copy: the cached geometry stays shared and untouched.
    const geometry = base.clone();
    const attribute = new InstancedBufferAttribute(colors, 3);
    geometry.setAttribute("aColor", attribute);
    const mesh = new InstancedMesh(geometry, material, TEXT_STROKE_CAPACITY);
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return { mesh, geometry, attribute };
  };

  const ink = new Color(PALETTE.ink);
  const backColors = new Float32Array(TEXT_STROKE_CAPACITY * 3);
  for (let i = 0; i < TEXT_STROKE_CAPACITY; i += 1) {
    backColors[i * 3] = ink.r;
    backColors[i * 3 + 1] = ink.g;
    backColors[i * 3 + 2] = ink.b;
  }
  const back = makeMesh("text-backing", TEXT_BACKING_RENDER_ORDER, backColors);
  const front = makeMesh(
    "text-strokes",
    TEXT_FRONT_RENDER_ORDER,
    new Float32Array(TEXT_STROKE_CAPACITY * 3),
  );

  // Per text: strokes in world units around its origin, a colour per stroke, and the pose.
  const geometry = new Float32Array(TEXT_ITEM_CAPACITY * TEXT_ITEM_STROKES * GEOMETRY_STRIDE);
  const colors = new Float32Array(TEXT_ITEM_CAPACITY * TEXT_ITEM_STROKES * 3);
  const strokeCounts = new Uint16Array(TEXT_ITEM_CAPACITY);
  const open = new Uint8Array(TEXT_ITEM_CAPACITY);
  const poses: TextPose[] = [];
  for (let i = 0; i < TEXT_ITEM_CAPACITY; i += 1) {
    poses.push({ x: 0, y: 0, z: 0, scale: 1, roll: 0 });
  }
  const buffer = createStrokeBuffer(TEXT_ITEM_STROKES);
  let liveStrokes = 0;
  let liveItems = 0;

  const itemMatrix = new Matrix4();
  const strokeMatrix = new Matrix4();
  const worldMatrix = new Matrix4();
  const rotation = new Quaternion();
  const rollQuaternion = new Quaternion();
  const lastRotation = new Quaternion();
  const scratchColor = new Color();
  const scratchPosition = new Vector3();
  const scratchScale = new Vector3();
  let structureDirty = true;
  let poseDirty = true;
  let lastReject: "none" | "pool" | "slot" = "none";
  let drawnSlots = -1;

  const flag = (attribute: InstancedBufferAttribute, count: number): void => {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  };

  const releaseSlot = (slot: number): void => {
    if (open[slot] !== 1) return;
    open[slot] = 0;
    liveStrokes -= strokeCounts[slot] ?? 0;
    strokeCounts[slot] = 0;
    liveItems -= 1;
    structureDirty = true;
  };

  return {
    back: back.mesh,
    front: front.mesh,
    get count() {
      return liveStrokes;
    },
    get items() {
      return liveItems;
    },
    get lastReject() {
      return lastReject;
    },
    strokesOf(slot) {
      return open[slot] === 1 ? (strokeCounts[slot] ?? 0) : 0;
    },
    open() {
      for (let slot = 0; slot < TEXT_ITEM_CAPACITY; slot += 1) {
        if (open[slot] === 1) continue;
        open[slot] = 1;
        strokeCounts[slot] = 0;
        const pose = poses[slot];
        if (pose !== undefined) {
          pose.x = 0;
          pose.y = 0;
          pose.z = 0;
          pose.scale = 1;
          pose.roll = 0;
        }
        liveItems += 1;
        poseDirty = true;
        return slot;
      }
      return -1;
    },
    addLine(slot, text, capHeight, color, x, y) {
      lastReject = "none";
      if (open[slot] !== 1) return false;
      writeStrokeText(text, buffer);
      const have = strokeCounts[slot] ?? 0;
      let take = Math.min(buffer.count, TEXT_ITEM_STROKES - have);
      if (liveStrokes + take > TEXT_STROKE_CAPACITY) {
        lastReject = "pool";
        return false;
      }
      const fitsSlot = take === buffer.count && !buffer.truncated;
      if (!fitsSlot) lastReject = "slot";
      take = Math.max(take, 0);
      const scale = capHeight / CAP_HEIGHT;
      scratchColor.setHex(color);
      for (let i = 0; i < take; i += 1) {
        const to = (slot * TEXT_ITEM_STROKES + have + i) * GEOMETRY_STRIDE;
        geometry[to] = (buffer.data[i * 4] ?? 0) * scale + x;
        geometry[to + 1] = (buffer.data[i * 4 + 1] ?? 0) * scale + y;
        geometry[to + 2] = (buffer.data[i * 4 + 2] ?? 0) * scale + x;
        geometry[to + 3] = (buffer.data[i * 4 + 3] ?? 0) * scale + y;
        geometry[to + 4] = STROKE_THICKNESS * scale;
        const tint = (slot * TEXT_ITEM_STROKES + have + i) * 3;
        colors[tint] = scratchColor.r;
        colors[tint + 1] = scratchColor.g;
        colors[tint + 2] = scratchColor.b;
      }
      strokeCounts[slot] = have + take;
      liveStrokes += take;
      structureDirty = true;
      return fitsSlot;
    },
    setPose(slot, x, y, z, scale, roll) {
      const pose = poses[slot];
      if (pose === undefined || open[slot] !== 1) return;
      if (
        pose.x === x &&
        pose.y === y &&
        pose.z === z &&
        pose.scale === scale &&
        pose.roll === roll
      ) {
        return;
      }
      pose.x = x;
      pose.y = y;
      pose.z = z;
      pose.scale = scale;
      pose.roll = roll;
      poseDirty = true;
    },
    release: releaseSlot,
    clear() {
      for (let slot = 0; slot < TEXT_ITEM_CAPACITY; slot += 1) releaseSlot(slot);
    },
    update(cameraRotation) {
      // Nothing is rewritten, nothing uploaded, unless a text or the camera changed.
      const turned = !lastRotation.equals(cameraRotation);
      if (!structureDirty && !poseDirty && !turned) return;
      lastRotation.copy(cameraRotation);
      const wasStructureDirty = structureDirty;
      structureDirty = false;
      poseDirty = false;
      // Which slots are drawn decides which instance holds which stroke: the colours are rewritten whenever that, or
      // the content, changes, and not for a mere move.
      let visible = 0;
      for (let slot = 0; slot < TEXT_ITEM_CAPACITY; slot += 1) {
        const pose = poses[slot];
        if (pose !== undefined && open[slot] === 1 && pose.scale >= MIN_SCALE) visible |= 1 << slot;
      }
      const recolor = wasStructureDirty || visible !== drawnSlots;
      drawnSlots = visible;
      let n = 0;
      for (let slot = 0; slot < TEXT_ITEM_CAPACITY; slot += 1) {
        const pose = poses[slot];
        if (pose === undefined || open[slot] !== 1 || pose.scale < MIN_SCALE) continue;
        rollQuaternion.set(0, 0, Math.sin(pose.roll / 2), Math.cos(pose.roll / 2));
        rotation.copy(cameraRotation).multiply(rollQuaternion);
        scratchPosition.set(pose.x, pose.y, pose.z);
        scratchScale.set(pose.scale, pose.scale, pose.scale);
        itemMatrix.compose(scratchPosition, rotation, scratchScale);
        const strokes = strokeCounts[slot] ?? 0;
        for (let s = 0; s < strokes; s += 1) {
          const from = (slot * TEXT_ITEM_STROKES + s) * GEOMETRY_STRIDE;
          const x1 = geometry[from] ?? 0;
          const y1 = geometry[from + 1] ?? 0;
          const dx = (geometry[from + 2] ?? 0) - x1;
          const dy = (geometry[from + 3] ?? 0) - y1;
          const thickness = geometry[from + 4] ?? 0;
          const length = Math.max(Math.hypot(dx, dy), 0.0001);
          const ux = dx / length;
          const uy = dy / length;
          const mx = x1 + dx / 2;
          const my = y1 + dy / 2;
          // Columns: the capsule's X, Y and Z axes. Y runs along the stroke.
          // prettier-ignore
          strokeMatrix.set(
            thickness * uy, length * ux, 0, mx,
            -thickness * ux, length * uy, 0, my,
            0, 0, thickness, 0,
            0, 0, 0, 1,
          );
          worldMatrix.multiplyMatrices(itemMatrix, strokeMatrix);
          front.mesh.setMatrixAt(n, worldMatrix);
          // The backing: thicker, and a little farther from the camera.
          // prettier-ignore
          strokeMatrix.set(
            thickness * uy * TEXT_BACKING_SCALE, length * ux, 0, mx,
            -thickness * ux * TEXT_BACKING_SCALE, length * uy, 0, my,
            0, 0, thickness * TEXT_BACKING_SCALE, -TEXT_BACKING_OFFSET / Math.max(pose.scale, MIN_SCALE),
            0, 0, 0, 1,
          );
          worldMatrix.multiplyMatrices(itemMatrix, strokeMatrix);
          back.mesh.setMatrixAt(n, worldMatrix);
          // The colour is written with the matrix: which slots are drawn decides which instance holds which stroke.
          const tint = (slot * TEXT_ITEM_STROKES + s) * 3;
          front.attribute.setXYZ(
            n,
            colors[tint] ?? 0,
            colors[tint + 1] ?? 0,
            colors[tint + 2] ?? 0,
          );
          n += 1;
        }
      }
      front.mesh.count = n;
      back.mesh.count = n;
      flag(front.mesh.instanceMatrix, n);
      flag(back.mesh.instanceMatrix, n);
      if (recolor) flag(front.attribute, n);
    },
    dispose() {
      for (const part of [front, back]) {
        part.mesh.removeFromParent();
        part.mesh.dispose();
        part.geometry.dispose();
      }
    },
  };
}
