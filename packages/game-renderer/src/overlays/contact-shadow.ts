import { CircleGeometry, Mesh, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { RendererKit } from "../kit";

const BUCKET = 0.05;
const Y = 0.003;
/** Stacked discs of the same translucent black: darker towards the middle, so the edge is soft, not a stain. */
export const CONTACT_SHADOW_LAYERS = [1, 0.7, 0.4] as const;

/** The radius a request is rounded to: its geometry is shared by every shadow in the bucket. */
export function contactShadowBucket(radius: number): number {
  return Math.max(Math.round(radius / BUCKET), 1) * BUCKET;
}

/**
 * A flat soft disc for the floor under an item, a flying item or a chef. Place it at the object's x and z (add the
 * surface height to y when it is on a counter). One draw call per shadow; shared geometry per radius bucket.
 */
export function createContactShadow(kit: RendererKit, radius: number): Mesh {
  const bucket = Math.max(Math.round(radius / BUCKET), 1);
  const geometry: BufferGeometry = kit.geometries.get(`overlay:contact-shadow:${bucket}`, () => {
    const discs = CONTACT_SHADOW_LAYERS.map(
      (share) => new CircleGeometry(bucket * BUCKET * share, 28),
    );
    const merged = mergeGeometries(discs, false);
    for (const disc of discs) disc.dispose();
    if (merged === null) throw new Error("contact shadow: the discs cannot be merged");
    return merged;
  });
  const mesh = new Mesh(geometry, kit.materials.shadowBlob);
  mesh.name = "contact-shadow";
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = Y;
  mesh.renderOrder = -1;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // The target highlight skips it: a floor disc is not something to outline.
  mesh.userData["noOutline"] = true;
  return mesh;
}
