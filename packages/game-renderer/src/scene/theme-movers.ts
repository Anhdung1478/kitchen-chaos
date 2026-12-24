import { Group, InstancedMesh, Matrix4, Mesh, type Object3D } from "three";
import type { LevelTheme, ModelKey } from "../keys.js";
import type { RendererKit } from "../kit.js";
import { instancedMaterial } from "../materials.js";
import type { CarPose, EruptionPose, LevelLayout, PlankPose, WalkerPose } from "../types.js";

/**
 * What a theme's movers.ts builds for one level: the things that move or signal in it. A theme implements only the
 * setters of the things it has. Every object is made when the level is built, so that a setter allocates nothing, and
 * starts hidden unless it is always there.
 */
export interface ThemeMovers {
  /** Added to the level's root. The level disposes the instanced meshes under it. */
  readonly root: Group;
  /** What belongs to them but never moves or changes (a sign's post): the level merges it with the scenery. */
  readonly still?: Object3D;
  setWalkers?(poses: readonly WalkerPose[]): void;
  setCars?(poses: readonly CarPose[]): void;
  setCarWarnings?(lit: readonly boolean[]): void;
  setPlanks?(poses: readonly PlankPose[]): void;
  setEruption?(pose: EruptionPose): void;
  /** Releases what is neither shared by the kit nor an instanced mesh under `root`. */
  dispose?(): void;
}

/** `env` is the group of the environment's live (dynamic and instanced) parts, for a mover that drives one of them. */
export type MoversFactory = (kit: RendererKit, layout: LevelLayout, env: Object3D) => ThemeMovers;

/** `capacity` hidden copies of the model `key` under `parent`. */
export function createModelPool(
  kit: RendererKit,
  parent: Object3D,
  key: ModelKey,
  theme: LevelTheme,
  capacity: number,
): Object3D[] {
  return Array.from({ length: capacity }, () => {
    const model = kit.registry.createSync(key, { theme });
    model.visible = false;
    parent.add(model);
    return model;
  });
}

/** Hides the copies from `from` on. */
export function hideFrom(pool: readonly Object3D[], from: number): void {
  for (let i = from; i < pool.length; i += 1) {
    const model = pool[i];
    if (model !== undefined) model.visible = false;
  }
}

export interface InstancePool {
  /** Places copy `index`, scaled evenly. */
  set(index: number, x: number, y: number, z: number, scale: number): void;
  /** Draws the first `count` copies: call after the `set`s. */
  show(count: number): void;
}

/**
 * Up to `capacity` copies of the model `key`, one instanced mesh (one draw call) for each of its meshes. The meshes of
 * the model must lie on the model's origin (their own transforms are not applied).
 */
export function createInstancePool(
  kit: RendererKit,
  parent: Object3D,
  key: ModelKey,
  theme: LevelTheme,
  capacity: number,
): InstancePool {
  const meshes: InstancedMesh[] = [];
  kit.registry.createSync(key, { theme }).traverse((part) => {
    if (!(part instanceof Mesh) || Array.isArray(part.material)) return;
    const mesh = new InstancedMesh(
      part.geometry,
      instancedMaterial(kit.materials, part.material),
      capacity,
    );
    mesh.name = key;
    mesh.count = 0;
    mesh.visible = false;
    // The copies move: no bounding sphere to keep up to date.
    mesh.frustumCulled = false;
    meshes.push(mesh);
    parent.add(mesh);
  });
  const matrix = new Matrix4();
  return {
    set(index, x, y, z, scale) {
      if (index >= capacity) return;
      matrix.makeScale(scale, scale, scale).setPosition(x, y, z);
      for (let i = 0; i < meshes.length; i += 1) meshes[i]?.setMatrixAt(index, matrix);
    },
    show(count) {
      for (let i = 0; i < meshes.length; i += 1) {
        const mesh = meshes[i];
        if (mesh === undefined) continue;
        mesh.count = Math.min(count, capacity);
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
