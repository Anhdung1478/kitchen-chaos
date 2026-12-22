// World-anchored DOM labels: each label element is registered with a function giving its world
// point; once per frame the scene projects every point through the camera and writes the element's
// transform and visibility directly (no React state per frame).
import type { Camera } from "three";
import { Vector3 } from "three";
import { hudLayoutFor } from "../ui/hudLayout";
import { placeCentred, placePrompt, type PlaceInput, type ScreenRect } from "./promptPlacement";

/** A label box on screen, anchored at its bottom centre (x, y), in CSS pixels. */
export interface TagBox {
  /** Lower orders move out of the way of higher ones. */
  order: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlaps(a: TagBox, b: TagBox): boolean {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 && a.y - a.h < b.y && b.y - b.h < a.y;
}

/**
 * Moves overlapping tags apart: the highest order stays; each lower one that would overlap a tag
 * already placed is lifted to sit just above it (one tag height), and checked again. Mutates `y`.
 * Meant for a handful of tags (the chefs' name tags, at most 4): O(n²), no allocation but the sort.
 */
export function separateTags(tags: TagBox[]): void {
  tags.sort((a, b) => b.order - a.order);
  for (let i = 1; i < tags.length; i++) {
    const t = tags[i] as TagBox;
    for (let round = 0; round < i; round++) {
      let moved = false;
      for (let j = 0; j < i; j++) {
        const placed = tags[j] as TagBox;
        if (!overlaps(t, placed)) continue;
        t.y = placed.y - placed.h;
        moved = true;
      }
      if (!moved) break;
    }
  }
}

interface Entry extends TagBox {
  readonly el: HTMLElement;
  readonly world: (out: Vector3) => boolean;
  /** Labels of one group are kept from overlapping (separateTags); null for none. */
  readonly group: string | null;
  readonly place: Placement | null;
  /** The element whose size is the label's (the anchor's first child, else the anchor). */
  box: HTMLElement | null;
  /** The position last written. */
  wx: number;
  wy: number;
  onScreen: boolean;
  shown: boolean | null;
}

/** Keeps a label where nothing painted over it hides it (promptPlacement.ts). */
export interface Placement {
  /**
   * `around`: above or below its point, the prompt. `centred`: right on its point, moved only when a
   * label of `avoidGroups` is in the way.
   */
  at: "around" | "centred";
  /** For `around`: space kept between the label's point and the label (a ring's radius and a gap). */
  clearance?: number;
  /** The world point of the thing to keep clear (the acting chef), false to keep nothing clear. */
  avoid?: (out: Vector3) => boolean;
  /** How big that thing is drawn around its point, in CSS pixels. */
  avoidSize?: { w: number; h: number };
  /** Groups of labels (every chef's name tag) the label must not touch; none when omitted. */
  avoidGroups?: readonly string[];
  /** The label's size where it is fixed (an SVG ring has no layout size to read); measured if not. */
  size?: { w: number; h: number };
  /**
   * Called when the label is placed, every frame, with where its point is from the label's middle:
   * `dx` pixels to the right, and on which side, or null when the point is beside the label. For a
   * pointer; it must not read the layout.
   */
  onPlaced?: (dx: number, side: "below" | "above" | null) => void;
}

export interface AnchorOptions {
  /**
   * Labels sharing a group are moved apart when they would overlap (name tags). A label with a
   * `place` is placed by that alone, and before the labels of no group, which can avoid its group.
   */
  group?: string;
  /** Within a group, the lower order is the one lifted. */
  order?: number;
  /** The label is moved to where nothing hides it. */
  place?: Placement;
}

const point = new Vector3();
const avoidPoint = new Vector3();
/** Reused every frame: the rectangles a label keeps clear, and where it ends up. */
const rectPool: ScreenRect[] = [];
const rects: ScreenRect[] = [];
const spot = { x: 0, y: 0 };
const NO_GROUPS: readonly string[] = [];
const placeInput: PlaceInput = {
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  clearance: 0,
  avoid: rects,
  top: 0,
  bottom: 0,
  width: 0,
};

/** Sets the rectangle `i` to a box of `w` by `h` with its centre at (x, y), and lists it. */
function avoidBox(i: number, x: number, y: number, w: number, h: number, soft: boolean): void {
  const r = rectAt(i);
  r.left = x - w / 2;
  r.right = x + w / 2;
  r.top = y - h / 2;
  r.bottom = y + h / 2;
  r.soft = soft;
  rects[i] = r;
}

function rectAt(i: number): ScreenRect {
  let r = rectPool[i];
  if (r === undefined) {
    r = { left: 0, right: 0, top: 0, bottom: 0, soft: false };
    rectPool[i] = r;
  }
  return r;
}

function show(e: Entry, shown: boolean): void {
  if (e.shown === shown) return;
  e.shown = shown;
  e.el.style.visibility = shown ? "visible" : "hidden";
}

export class AnchorRegistry {
  private readonly entries = new Map<string, Entry>();
  private readonly grouped = new Map<string, Entry[]>();
  /** Reports size changes of the measured boxes, so a frame never reads the layout. */
  private readonly resizes: ResizeObserver | null =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((records) => {
          for (const r of records) {
            const e = this.boxes.get(r.target);
            if (e === undefined) continue;
            const size = r.borderBoxSize?.[0];
            e.w = size ? size.inlineSize : (r.target as HTMLElement).offsetWidth;
            e.h = size ? size.blockSize : (r.target as HTMLElement).offsetHeight;
          }
        });
  private readonly boxes = new Map<Element, Entry>();

  get size(): number {
    return this.entries.size;
  }

  /**
   * Follows `world` with `el` from the next projection. `world` writes the point and returns false
   * to hide the label. The returned function unregisters (only this registration: an id registered
   * again since then is kept).
   */
  register(
    id: string,
    el: HTMLElement,
    world: (out: Vector3) => boolean,
    options: AnchorOptions = {},
  ): () => void {
    const entry: Entry = {
      el,
      world,
      group: options.group ?? null,
      place: options.place ?? null,
      order: options.order ?? 0,
      box: null,
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      wx: Number.NaN,
      wy: Number.NaN,
      onScreen: false,
      shown: null,
    };
    this.entries.set(id, entry);
    return () => {
      if (this.entries.get(id) === entry) this.entries.delete(id);
      this.release(entry);
    };
  }

  private release(e: Entry): void {
    if (e.box === null) return;
    this.resizes?.unobserve(e.box);
    this.boxes.delete(e.box);
    e.box = null;
  }

  /**
   * Keeps a label's size current. The size is read from the layout once, when the label's box
   * first appears (or is replaced); after that the ResizeObserver reports changes. Without one
   * (a test environment) the first reading stays.
   */
  private measure(e: Entry): void {
    const fixed = e.place?.size;
    if (fixed !== undefined) {
      e.w = fixed.w;
      e.h = fixed.h;
      return;
    }
    const box = e.el.firstElementChild instanceof HTMLElement ? e.el.firstElementChild : e.el;
    if (box === e.box) return;
    this.release(e);
    e.box = box;
    e.w = box.offsetWidth;
    e.h = box.offsetHeight;
    if (this.resizes !== null) {
      this.boxes.set(box, e);
      this.resizes.observe(box);
    }
  }

  /**
   * Places every label at its projected point (CSS pixels of a viewport of `size`), hidden when
   * world() says so, off-screen, or behind the top or bottom HUD band. Labels of a group are first
   * moved apart (separateTags). The transform is an important inline declaration, so no
   * stylesheet rule can override the position.
   */
  project(camera: Camera, size: { width: number; height: number }): void {
    if (this.entries.size === 0) return;
    camera.updateMatrixWorld();
    const { width, height } = size;
    // The same bands the camera fit keeps clear for this window size (ui/hudLayout.ts).
    const layout = hudLayoutFor(size);
    const top = layout.band;
    const bottom = height - layout.bottom;
    for (const list of this.grouped.values()) list.length = 0;

    for (const e of this.entries.values()) {
      e.onScreen = false;
      if (!e.world(point)) continue;
      point.project(camera);
      e.x = Math.round(((point.x + 1) / 2) * width);
      e.y = Math.round(((1 - point.y) / 2) * height);
      e.onScreen = point.z >= -1 && point.z <= 1 && e.x >= 0 && e.x <= width;
      if (e.onScreen && (e.group !== null || e.place !== null)) this.measure(e);
      if (e.onScreen && e.place === null) this.enlist(e);
    }
    for (const list of this.grouped.values()) if (list.length > 1) separateTags(list);

    placeInput.top = top;
    placeInput.bottom = bottom;
    placeInput.width = width;
    // The labels of a group first (the carried vessels' rings): the prompt keeps clear of them.
    for (const e of this.entries.values()) {
      if (e.place === null || !e.onScreen || e.group === null) continue;
      this.placeLabel(e, e.place, camera, width, height);
      this.enlist(e);
    }
    for (const e of this.entries.values()) {
      if (e.place === null || !e.onScreen || e.group !== null) continue;
      this.placeLabel(e, e.place, camera, width, height);
    }

    for (const e of this.entries.values()) {
      const visible = e.onScreen && e.y >= top && e.y <= bottom;
      if (visible && (e.x !== e.wx || e.y !== e.wy)) {
        e.wx = e.x;
        e.wy = e.y;
        e.el.style.setProperty("transform", `translate3d(${e.x}px, ${e.y}px, 0px)`, "important");
      }
      show(e, visible);
    }
  }

  /** Adds a label to its group's list for this frame. */
  private enlist(e: Entry): void {
    if (e.group === null) return;
    let list = this.grouped.get(e.group);
    if (list === undefined) {
      list = [];
      this.grouped.set(e.group, list);
    }
    list.push(e);
  }

  /** Moves a label to where nothing hides it: clear of its thing and of the groups it avoids. */
  private placeLabel(
    e: Entry,
    place: Placement,
    camera: Camera,
    width: number,
    height: number,
  ): void {
    let n = 0;
    if (place.avoidSize !== undefined && place.avoid?.(avoidPoint) === true) {
      avoidPoint.project(camera);
      const cx = ((avoidPoint.x + 1) / 2) * width;
      const cy = ((1 - avoidPoint.y) / 2) * height;
      avoidBox(n++, cx, cy, place.avoidSize.w, place.avoidSize.h, true);
    }
    // Every name tag (already separated) is kept clear too, the label's own chef's included.
    for (const group of place.avoidGroups ?? NO_GROUPS) {
      const others = this.grouped.get(group);
      if (others === undefined) continue;
      for (const o of others) {
        const centre = o.place?.at === "centred" ? o.y : o.y - o.h / 2;
        avoidBox(n++, o.x, centre, o.w, o.h, false);
      }
    }
    rects.length = n;
    placeInput.x = e.x;
    placeInput.y = e.y;
    placeInput.w = e.w;
    placeInput.h = e.h;
    placeInput.clearance = place.clearance ?? 0;
    if (place.at === "centred") placeCentred(placeInput, spot);
    else placePrompt(placeInput, spot);
    if (place.onPlaced !== undefined) {
      const dx = e.x - spot.x;
      place.onPlaced(dx, Math.abs(dx) > e.w / 2 ? null : spot.y <= e.y ? "below" : "above");
    }
    e.x = spot.x;
    e.y = spot.y;
  }

  /** Forgets every label (a new match generation). */
  clear(): void {
    this.resizes?.disconnect();
    this.boxes.clear();
    this.entries.clear();
    this.grouped.clear();
  }
}

/** The app's one registry: WorldLabels registers, the scene projects. */
export const anchors = new AnchorRegistry();
