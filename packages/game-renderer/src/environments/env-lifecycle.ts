import type { Object3D } from "three";
import type { KitResource, RendererKit } from "../kit.js";

const attached = new WeakMap<Object3D, () => void>();

/**
 * Has the kit update and dispose `resource` (an environment's animation and the textures it owns), and ties it to
 * `object`, one of the environment's live parts: a level view that holds the object releases the resource when it is
 * disposed (`releaseAttached`), and the kit releases it on `kit.dispose()` otherwise. Released once either way.
 */
export function ownWithObject(kit: RendererKit, object: Object3D, resource: KitResource): void {
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    untrack();
    resource.dispose();
  };
  const untrack = kit.own({
    ...(resource.update ? { update: resource.update } : {}),
    dispose: release,
  });
  attached.set(object, release);
}

/** Releases every resource tied with `ownWithObject` to `root` or an object under it. */
export function releaseAttached(root: Object3D): void {
  root.traverse((object) => {
    const release = attached.get(object);
    if (release === undefined) return;
    attached.delete(object);
    release();
  });
}
