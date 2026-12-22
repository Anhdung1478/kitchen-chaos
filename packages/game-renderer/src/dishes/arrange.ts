import { Mesh, type Object3D } from "three";
import { OWN_VESSEL } from "../ingredients/common";
import { getModelMeta, type ContentLayer } from "../meta";
import { DEFAULT_ANCHORS } from "../style/proportions";

/** A base (rice, noodles) is drawn this much larger than a topping, so it reads as the body of the dish. */
const BASE_BOOST = 1.15;
/** Toppings sit this much higher when a base is under them. */
const BASE_RAISE = 0.03;
/** Each extra topping on an already used slot goes this much higher, so no two share a position. */
const OVERFLOW_RAISE = 0.04;
/** A second liquid on the same holder is lifted by this much, to keep the two surfaces from fighting. */
const LIQUID_SEPARATION = 0.004;
/** The radius at which a liquid look exactly fills a holder with scale 1: the puddle models are 0.2 wide. */
const LIQUID_REFERENCE_RADIUS = 0.2;
/** The base layer's top is lifted to clear the liquid surface by this much, so rice shows through a curry or broth. */
const LIQUID_CLEARANCE = 0.02;
const SLOT_TURN = (72 * Math.PI) / 180;

const FALLBACK = DEFAULT_ANCHORS.container;
const FALLBACK_SLOTS = FALLBACK.contents ?? [[0, 0.03, 0]];
const FALLBACK_SCALE = FALLBACK.contentScale ?? 0.6;

/** The highest y of the food in the item's own space, at scale 1 (geometry bounds; no allocation, no matrix update). */
function localTop(node: Object3D, scaleY = 1, offset = 0): number {
  let top = Number.NEGATIVE_INFINITY;
  if (node instanceof Mesh) {
    const geometry = node.geometry;
    if (geometry.boundingBox === null) geometry.computeBoundingBox();
    if (geometry.boundingBox !== null) top = geometry.boundingBox.max.y * scaleY + offset;
  }
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (child === undefined || child.name === OWN_VESSEL) continue;
    const t = localTop(child, scaleY * child.scale.y, offset + child.position.y * scaleY);
    if (t > top) top = t;
  }
  return top;
}

/** The layer of an item; an unknown look (no metadata, or no layer) counts as a topping. */
function layerOf(item: Object3D): ContentLayer {
  return getModelMeta(item)?.layer ?? "topping";
}

/**
 * Parents and positions ingredient models on a container or in cookware, by layer (never by ingredient name):
 * - liquid: at (0, liquidY, 0), xz scale liquidRadius / 0.2, y scale 1, so a puddle fills the holder;
 * - base (the first one): slot 0, scale contentScale * 1.15;
 * - toppings: the remaining slots in order (slot 0 when there is no base), scale contentScale, turned by slot * 72 degrees,
 *   0.03 higher when a base is present. Toppings beyond the last slot go back to slots 1 and up, raised by 0.04 for each
 *   lap, so no two items share a position (a holder with one slot stacks them on it). A second base counts as a topping.
 *
 * When the contents include a liquid, the base (and the toppings on it) are lifted just enough for the base's top to
 * clear the liquid surface by 0.02. It never removes items that left the contents: the caller detaches stale items.
 *
 * The holder takes the place of the bowl or pot an item stands in on its own, so that one is hidden.
 *
 * A holder without anchors, and an item without a layer, use the container defaults and the topping layer: nothing throws.
 * Every transform is written absolutely, so calling it again with the same items changes nothing (it does not allocate,
 * and an item that already is a child of the holder is not re-parented, which keeps the child order stable).
 */
export function arrangeContents(holder: Object3D, items: readonly Object3D[]): void {
  const anchors = getModelMeta(holder)?.anchors;
  const declared = anchors?.contents;
  const slots = declared !== undefined && declared.length > 0 ? declared : FALLBACK_SLOTS;
  const contentScale = anchors?.contentScale ?? FALLBACK_SCALE;
  const liquidScale = (anchors?.liquidRadius ?? LIQUID_REFERENCE_RADIUS) / LIQUID_REFERENCE_RADIUS;
  const liquidY = anchors?.liquidY ?? slots[0]?.[1] ?? 0;

  let baseIndex = -1;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item !== undefined && layerOf(item) === "base") {
      baseIndex = i;
      break;
    }
  }
  const hasBase = baseIndex >= 0;
  let baseLift = 0;
  const baseItem = hasBase ? items[baseIndex] : undefined;
  if (baseItem !== undefined) {
    let liquidTop = Number.NEGATIVE_INFINITY;
    let seen = 0;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item === undefined || layerOf(item) !== "liquid") continue;
      const top = liquidY + seen * LIQUID_SEPARATION + localTop(item);
      if (top > liquidTop) liquidTop = top;
      seen += 1;
    }
    if (seen > 0 && Number.isFinite(liquidTop)) {
      const baseTop = (slots[0]?.[1] ?? 0) + localTop(baseItem) * contentScale * BASE_BOOST;
      if (Number.isFinite(baseTop)) baseLift = Math.max(0, liquidTop + LIQUID_CLEARANCE - baseTop);
    }
  }
  const firstToppingSlot = hasBase ? 1 : 0;
  const free = Math.max(0, slots.length - firstToppingSlot);

  let topping = 0;
  let liquid = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item === undefined) continue;
    if (item.parent !== holder) holder.add(item);
    const vessel = item.getObjectByName(OWN_VESSEL);
    if (vessel !== undefined) vessel.visible = false;
    if (layerOf(item) === "liquid") {
      item.position.set(0, liquidY + liquid * LIQUID_SEPARATION, 0);
      item.rotation.set(0, 0, 0);
      item.scale.set(liquidScale, 1, liquidScale);
      liquid += 1;
      continue;
    }
    if (i === baseIndex) {
      const [x = 0, y = 0, z = 0] = slots[0] ?? [];
      item.position.set(x, y + baseLift, z);
      item.rotation.set(0, 0, 0);
      item.scale.setScalar(contentScale * BASE_BOOST);
      continue;
    }
    let slot: number;
    let lift = hasBase ? BASE_RAISE + baseLift : 0;
    if (topping < free) {
      slot = firstToppingSlot + topping;
    } else {
      const overflow = topping - free;
      const lanes = slots.length > 1 ? slots.length - 1 : 1;
      slot = slots.length > 1 ? 1 + (overflow % lanes) : 0;
      lift += OVERFLOW_RAISE * (Math.floor(overflow / lanes) + 1);
    }
    const [x = 0, y = 0, z = 0] = slots[slot] ?? [];
    item.position.set(x, y + lift, z);
    item.rotation.set(0, slot * SLOT_TURN, 0);
    item.scale.setScalar(contentScale);
    topping += 1;
  }
}
