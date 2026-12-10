import {
  BackSide,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Mesh,
  ShaderMaterial,
  type Object3D,
} from "three";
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
   */
  setTarget(target: Object3D | null): void;
  /** Outline colour: the local player's slot colour. */
  setSlot(slot: SlotIndex): void;
  dispose(): void;
}

/** World width of the outline, whatever the scale of the model. */
export const HIGHLIGHT_WIDTH = 0.05;
const SLOT_ORDER = [
  SLOT_COLOR_HEX.coral,
  SLOT_COLOR_HEX.sky,
  SLOT_COLOR_HEX.lime,
  SLOT_COLOR_HEX.sun,
] as const;

const VERTEX = /* glsl */ `
uniform float uWidth;
void main() {
  mat4 model = modelMatrix;
  #ifdef USE_INSTANCING
  model = model * instanceMatrix;
  #endif
  float scale = max(length(model[0].xyz), 1e-5);
  vec3 grown = position + normal * (uWidth / scale);
  gl_Position = projectionMatrix * viewMatrix * model * vec4(grown, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
void main() {
  float pulse = 0.925 + 0.075 * sin(6.28318530718 * 2.0 * uTime);
  gl_FragColor = vec4(uColor * pulse, 1.0);
  #include <colorspace_fragment>
}
`;

function hullMaterial(kit: RendererKit): ShaderMaterial {
  return kit.materials.custom(
    "overlay-hull",
    () =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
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
  const root = new Group();
  root.name = "target-highlight";
  // What an idle hull points at, so a hidden hull keeps no reference to a model that may be gone.
  const idle = new BufferGeometry();
  const meshHulls: Mesh[] = [];
  const instancedHulls: InstancedMesh[] = [];

  let target: Object3D | null = null;
  let wasAttached = false;
  const found: Mesh[] = [];
  const collect = (object: Object3D): void => {
    if ((object as Mesh).isMesh === true) found.push(object as Mesh);
  };

  const hide = (hulls: readonly Mesh[], from: number): void => {
    for (let i = from; i < hulls.length; i += 1) {
      const hull = hulls[i];
      if (hull === undefined || !hull.visible) continue;
      hull.visible = false;
      hull.geometry = idle;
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
        let made = instancedHulls[instanced];
        if (made === undefined) {
          made = new InstancedMesh(idle, material, 1);
          made.matrixAutoUpdate = false;
          made.frustumCulled = false;
          instancedHulls.push(made);
          root.add(made);
        }
        instanced += 1;
        // Shares the source's matrices, so the outline follows every instance without a copy.
        made.instanceMatrix = sourceInstanced.instanceMatrix;
        made.count = sourceInstanced.count;
        hull = made;
      } else {
        let made = meshHulls[plain];
        if (made === undefined) {
          made = new Mesh(idle, material);
          made.matrixAutoUpdate = false;
          made.frustumCulled = false;
          meshHulls.push(made);
          root.add(made);
        }
        plain += 1;
        hull = made;
      }
      hull.visible = true;
      hull.geometry = source.geometry;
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
    for (const hull of instancedHulls) hull.dispose();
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
    },
    dispose,
  };
}
