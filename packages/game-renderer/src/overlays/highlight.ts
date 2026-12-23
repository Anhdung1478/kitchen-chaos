import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  ShaderMaterial,
  type Material,
  type Object3D,
  type SkinnedMesh,
} from "three";
import { glsl } from "./glsl";
import { buildSmoothHull } from "./smooth-hull";
import type { RendererKit } from "../kit";
import type { SlotIndex } from "../keys";
import { SLOT_COLOR_HEX } from "../style/palette";

export interface TargetHighlight {
  /** Add to the scene root (identity transform). One draw call per visible mesh of the target. */
  readonly root: Group;
  /**
   * Outlines every visible mesh under `target` (the target itself included, instanced meshes too), following it
   * as it moves. The target's own materials are never touched. A target that was in a scene when it was set and is
   * taken out of it is released on the next update; one that never had a parent (a station proxy) is followed as is.
   *
   * Which meshes get an outline: every visible `Mesh` and `InstancedMesh` under the target except
   * - a mesh whose `userData.noOutline` is true (contact shadows are marked this way),
   * - a transparent mesh that does not cast shadows (liquids, glass, shadow discs: nothing solid to outline),
   * - a `SkinnedMesh`: its hull would show the bind pose. The chefs are rigid parts under bone Object3Ds, not
   *   skinned, so they are outlined and follow their animation.
   * Outline directions come from welded, area-weighted normals computed once per source geometry (cached; the cache
   * entry is freed when the source geometry is disposed), so hard-edged boxes and thin plates outline cleanly.
   */
  setTarget(target: Object3D | null): void;
  /** Outline colour: the local player's slot colour. */
  setSlot(slot: SlotIndex): void;
  dispose(): void;
}

/** World width of the outline, whatever the scale of the model. */
export const HIGHLIGHT_WIDTH = 0.075;
export const HIGHLIGHT_PULSE_HZ = 2;
export const HIGHLIGHT_PULSE_MIN = 0.85;
export const HIGHLIGHT_PULSE_MAX = 1;

/** The brightness factor of the outline at kit time `time`: the same formula as the fragment shader. */
export function highlightPulse(time: number): number {
  const mid = (HIGHLIGHT_PULSE_MAX + HIGHLIGHT_PULSE_MIN) / 2;
  const half = (HIGHLIGHT_PULSE_MAX - HIGHLIGHT_PULSE_MIN) / 2;
  return mid + half * Math.sin(2 * Math.PI * HIGHLIGHT_PULSE_HZ * time);
}
const SLOT_ORDER = [
  SLOT_COLOR_HEX.coral,
  SLOT_COLOR_HEX.sky,
  SLOT_COLOR_HEX.lime,
  SLOT_COLOR_HEX.sun,
] as const;

export const HIGHLIGHT_VERTEX = /* glsl */ `
attribute vec3 aSmooth;
uniform float uWidth;
void main() {
  mat4 model = modelMatrix;
  #ifdef USE_INSTANCING
  model = model * instanceMatrix;
  #endif
  float scale = max(length(model[0].xyz), 1e-5);
  vec3 grown = position + aSmooth * (uWidth / scale);
  gl_Position = projectionMatrix * viewMatrix * model * vec4(grown, 1.0);
}
`;

export const HIGHLIGHT_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
void main() {
  float pulse = ${glsl((HIGHLIGHT_PULSE_MAX + HIGHLIGHT_PULSE_MIN) / 2)} + ${glsl((HIGHLIGHT_PULSE_MAX - HIGHLIGHT_PULSE_MIN) / 2)} * sin(6.28318530718 * ${glsl(HIGHLIGHT_PULSE_HZ)} * uTime);
  gl_FragColor = vec4(uColor * pulse, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * The outline hull's material. An `InstancedMesh` hull takes its own copy (`instanced`): three.js compiles another
 * program for instanced draws, and one material drawn by both kinds would be re-resolved every frame. The copy is
 * built, not cloned, so it reads the kit's time like the first; `setSlot` sets the colour of both.
 */
function hullMaterial(kit: RendererKit, instanced = false): ShaderMaterial {
  return kit.materials.custom(
    instanced ? "overlay-hull-instanced" : "overlay-hull",
    () =>
      new ShaderMaterial({
        vertexShader: HIGHLIGHT_VERTEX,
        fragmentShader: HIGHLIGHT_FRAGMENT,
        uniforms: {
          uWidth: { value: HIGHLIGHT_WIDTH },
          uColor: { value: new Color(SLOT_ORDER[0]) },
          uTime: kit.time,
        },
        side: BackSide,
        depthWrite: true,
        toneMapped: false,
      }),
  );
}

export function createTargetHighlight(kit: RendererKit): TargetHighlight {
  const material = hullMaterial(kit);
  const instancedHullMaterial = hullMaterial(kit, true);
  const root = new Group();
  root.name = "target-highlight";
  // What an idle hull points at, so a hidden hull keeps no reference to a model that may be gone.
  // It has a position like every hull: three.js picks the program by that too.
  const idle = new BufferGeometry();
  idle.setAttribute("position", new BufferAttribute(new Float32Array(3), 3));
  const meshHulls: Mesh[] = [];
  const instancedHulls: InstancedMesh[] = [];

  let target: Object3D | null = null;
  let wasAttached = false;
  const found: Mesh[] = [];
  const collect = (object: Object3D): void => {
    const mesh = object as Mesh;
    if (mesh.isMesh !== true || !isOutlined(mesh)) return;
    found.push(mesh);
  };

  // Hull geometry per source geometry; freed with the source.
  const smooth = new WeakMap<BufferGeometry, BufferGeometry>();
  const onSourceDispose = (event: { readonly target: unknown }): void => {
    const source = event.target as BufferGeometry;
    smooth.get(source)?.dispose();
    smooth.delete(source);
  };
  const hullGeometryOf = (source: BufferGeometry): BufferGeometry => {
    let hull = smooth.get(source);
    if (hull === undefined) {
      hull = buildSmoothHull(source);
      smooth.set(source, hull);
      source.addEventListener("dispose", onSourceDispose);
    }
    return hull;
  };
  // An instanced hull's own matrices, swapped back whenever it stops sharing the source's.
  const ownMatrices = new WeakMap<InstancedMesh, InstancedBufferAttribute>();

  const addHull = (hull: Mesh): void => {
    hull.matrixAutoUpdate = false;
    hull.frustumCulled = false;
    hull.visible = false;
    root.add(hull);
  };
  const addMeshHull = (): Mesh => {
    const hull = new Mesh(idle, material);
    meshHulls.push(hull);
    addHull(hull);
    return hull;
  };
  const addInstancedHull = (): InstancedMesh => {
    const hull = new InstancedMesh(idle, instancedHullMaterial, 1);
    ownMatrices.set(hull, hull.instanceMatrix);
    instancedHulls.push(hull);
    addHull(hull);
    return hull;
  };
  // One of each from the start, hidden: compiling the scene ahead of a match then finds both programs. Without them
  // the first outline of a match would wait for its own.
  addMeshHull();
  addInstancedHull();

  const hide = (hulls: readonly Mesh[], from: number): void => {
    for (let i = from; i < hulls.length; i += 1) {
      const hull = hulls[i];
      if (hull === undefined || !hull.visible) continue;
      hull.visible = false;
      hull.geometry = idle;
      const own = ownMatrices.get(hull as InstancedMesh);
      if (own !== undefined) (hull as InstancedMesh).instanceMatrix = own;
    }
  };

  const refresh = (): void => {
    found.length = 0;
    if (target !== null) {
      target.updateWorldMatrix(true, true);
      target.traverseVisible(collect);
    }
    let plain = 0;
    let instanced = 0;
    for (const source of found) {
      let hull: Mesh | undefined;
      if ((source as InstancedMesh).isInstancedMesh === true) {
        const sourceInstanced = source as InstancedMesh;
        const made = instancedHulls[instanced] ?? addInstancedHull();
        instanced += 1;
        // Shares the source's matrices, so the outline follows every instance without a copy.
        made.instanceMatrix = sourceInstanced.instanceMatrix;
        made.count = sourceInstanced.count;
        hull = made;
      } else {
        const made = meshHulls[plain] ?? addMeshHull();
        plain += 1;
        hull = made;
      }
      hull.visible = true;
      hull.geometry = hullGeometryOf(source.geometry);
      hull.matrix.copy(source.matrixWorld);
      hull.matrixWorld.copy(source.matrixWorld);
    }
    hide(meshHulls, plain);
    hide(instancedHulls, instanced);
  };

  const release = kit.own({
    update() {
      if (target === null) return;
      if (wasAttached && target.parent === null) {
        target = null;
        wasAttached = false;
      }
      refresh();
    },
    dispose,
  });

  function dispose(): void {
    release();
    target = null;
    found.length = 0;
    for (const hull of instancedHulls) {
      // Never dispose while sharing the source's matrices: that would free the source's buffer.
      const own = ownMatrices.get(hull);
      if (own !== undefined) hull.instanceMatrix = own;
      hull.dispose();
    }
    instancedHulls.length = 0;
    meshHulls.length = 0;
    root.removeFromParent();
    root.clear();
    idle.dispose();
  }

  return {
    root,
    setTarget(next) {
      target = next;
      wasAttached = next !== null && next.parent !== null;
      refresh();
    },
    setSlot(slot) {
      material.uniforms["uColor"]?.value.setHex(SLOT_ORDER[slot]);
      instancedHullMaterial.uniforms["uColor"]?.value.setHex(SLOT_ORDER[slot]);
    },
    dispose,
  };
}

function isTransparent(material: Material | readonly Material[]): boolean {
  return Array.isArray(material)
    ? material.every((m: Material) => m.transparent)
    : (material as Material).transparent;
}

function isOutlined(mesh: Mesh): boolean {
  if ((mesh as SkinnedMesh).isSkinnedMesh === true) return false;
  if (mesh.userData["noOutline"] === true) return false;
  return mesh.castShadow || !isTransparent(mesh.material);
}
