import type { Object3D } from "three";
import type { ModelFamily, ModelKey } from "./keys";
import type { Vec3 } from "./types";

export interface ModelAnchors {
  /** Where an item placed on this model sits (stations). */
  readonly top?: Vec3;
  /** Content slots (cookware, containers). */
  readonly contents?: readonly Vec3[];
  /** Scale applied to models inside. */
  readonly contentScale?: number;
  /** Radius a "liquid" layer is scaled to. */
  readonly liquidRadius?: number;
  /** Height of the liquid layer. */
  readonly liquidY?: number;
  /** Effect emission point (steam, spatter, flames, nozzle). */
  readonly fx?: Vec3;
  /** Where the progress ring floats. */
  readonly ring?: Vec3;
}

export type ContentLayer = "liquid" | "base" | "topping";

export interface ModelMeta {
  readonly key: ModelKey;
  /**
   * The family of the key. A key with no look at all, and a key that does not even parse, yields an empty invisible
   * placeholder with `blockout: true` and `family: "env"` (the "env" family may be empty): check `blockout` and the
   * key, not the family alone, to tell it from a real environment model.
   */
  readonly family: ModelFamily;
  readonly blockout: boolean;
  readonly anchors: ModelAnchors;
  /** Promised half-extents in x and z. */
  readonly footprint: readonly [number, number];
  /** Ingredients only. */
  readonly layer?: ContentLayer;
  /** Ingredients only: 1 = whole. */
  readonly pieces?: number;
  /** On a child: excluded from static merging. */
  readonly dynamic?: boolean;
}

function kcOf(object: Object3D): Record<string, unknown> | null {
  const kc: unknown = object.userData["kc"];
  return typeof kc === "object" && kc !== null ? (kc as Record<string, unknown>) : null;
}

/** The metadata stored in object.userData.kc (plain JSON, so it survives Object3D.clone), or null. */
export function getModelMeta(object: Object3D): ModelMeta | null {
  const kc = kcOf(object);
  if (kc === null || typeof kc["key"] !== "string" || typeof kc["family"] !== "string") return null;
  return kc as unknown as ModelMeta;
}

/** Replaces the metadata, keeping a dynamic mark when the object has one. */
export function setModelMeta(object: Object3D, meta: ModelMeta): void {
  const dynamic = kcOf(object)?.["dynamic"] === true;
  object.userData["kc"] = JSON.parse(JSON.stringify(dynamic ? { ...meta, dynamic } : meta));
}

/** Marks a child that changes at runtime (liquid, stacks, glow): excluded from static merging and from luminance tests. */
export function markDynamic(object: Object3D): void {
  object.userData["kc"] = { ...kcOf(object), dynamic: true };
}

/** Whether `object` itself carries the dynamic mark (markDynamic); its ancestors are not consulted. */
export function isDynamic(object: Object3D): boolean {
  return kcOf(object)?.["dynamic"] === true;
}
