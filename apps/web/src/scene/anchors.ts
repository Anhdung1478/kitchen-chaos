// World-anchored DOM labels: each label element is registered with a function giving its world
// point; once per frame the scene projects every point through the camera and writes the element's
// transform and visibility directly (no React state per frame).
import type { Camera } from "three";
import { Vector3 } from "three";
import { hudLayoutFor } from "../ui/hudLayout";
import {
  placeAtStation,
  placeCentred,
  placeCount,
  placeOnTag,
  placePrompt,
  placeTag,
  TAG_MARGIN,
  TAG_STAYS_MS,
  type Hold,
  type OnTag,
  type PileSpot,
  type PlaceInput,
  type ScreenRect,
} from "./promptPlacement";
import { prefersReducedMotion, subscribeReducedMotion } from "./reducedMotion";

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
  /** For a name tag: which of its spots it has (-1 for none), and since when. */
  spot: number;
  since: number;
  /** Where its chef was last seen to walk, and when. */
  fromX: number;
  fromY: number;
  walkedAt: number;
  /** Its point on screen this frame. */
  homeX: number;
  homeY: number;
  /** Where that is from its point, and how far the tag is still from there. */
  offX: number;
  offY: number;
  lagX: number;
  lagY: number;
}

/** On which side of a label its point is. */
export type PointerSide = "below" | "above" | "left" | "right";

/** Keeps a label where nothing painted over it hides it (promptPlacement.ts). */
export interface Placement {
  /**
   * `around`: above or below its point. `station`: the prompt, which never leaves the station at its
   * point; the name tags and the counts of dishes give way to it. `centred`: right on its point, moved
   * only when a label of `avoidGroups` is in the way. `chef`: over its point or elsewhere round the
   * chef, a name tag, where it covers no food. `tag`: on the name tag of the chef `on`. `pile`: a count
   * of dishes, over its point or at another side of its station, hidden while none of them is free.
   */
  at: "around" | "station" | "centred" | "chef" | "tag" | "pile";
  /**
   * For `around` and `station`: space kept between the label's point and the label (a ring's radius and
   * a gap), or what gives it this frame.
   */
  clearance?: number | (() => number);
  /** The same in tiles, as wide as one is on screen; `clearance` is then the least. */
  clearanceTiles?: number;
  /** For `around`: it also keeps clear of the food near its point (setObstacles). */
  avoidFood?: boolean;
  /** The world point of the thing to keep clear (the acting chef), false to keep nothing clear. */
  avoid?: (out: Vector3) => boolean;
  /** How big that thing is drawn around its point, in tiles as wide as one is on screen. */
  avoidSize?: { w: number; h: number };
  /** Groups of labels (every chef's name tag) the label must not touch; none when omitted. */
  avoidGroups?: readonly string[];
  /** The label's size where it is fixed (an SVG ring has no layout size to read); measured if not. */
  size?: { w: number; h: number };
  /** For `tag`: the chef, by the order of the name tag. */
  on?: number;
  /** For `pile`: its station, the middle of that, the station's other pile, and where it may be. */
  pile?: {
    station: number;
    middle: (out: Vector3) => boolean;
    other: (out: Vector3) => boolean;
    spots: readonly PileSpot[];
  };
  /**
   * For `station` and `tag`: called when the label is placed, every frame, with where its point is from
   * the label's middle, `dx` pixels to the right, and on which side. For a pointer; it must not read the
   * layout.
   */
  onPlaced?: (dx: number, side: PointerSide) => void;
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

/** Something that name tags and the prompt leave in sight: a box round a world point, in tiles. */
export type AddObstacle = (
  x: number,
  y: number,
  z: number,
  /** Its size as it is seen. */
  w: number,
  h: number,
  /**
   * For food, how much it matters (ScreenRect); null for a chef. Less than nothing is for a station that
   * takes a throw: only the throw label over a chef leaves that in sight, so as not to seem to mean it.
   */
  food: number | null,
  /** The chef it is, or is held by; -1 for none. */
  slot?: number,
  /** The station it lies on. */
  station?: number,
) => void;
interface Obstacle extends ScreenRect {
  slot: number;
  station: number;
}
/** A name tag that takes another place glides there: what is left of the way after this long is 1/e. */
const GLIDE_MS = 45;
/** A chef who has not come this far for this long stands. */
const STEP_PX = 4;
const STANDS_MS = 200;
/** Food this far from the prompt's target, in tiles, is no matter for the prompt. */
const NEAR = { x: 2.2, y: 2.6 } as const;
/**
 * How far a prompt may go up or down from its place to clear a pile, how far from the middle of a station
 * a label beside it begins, and how far the front of the station's top is, all in tiles.
 */
const HELD_LIFT = 0.6;
const COUNT_BESIDE = 0.52;
const COUNT_FRONT = 0.44;
/** From over the head of a chef to the feet, for one who is not among the obstacles. */
const CHEF_TALL = 1.8;
/** How near the pointer may come to the end of its label (the .prompt::after of WorldLabels.module.css). */
const POINTER_END = 0.75;

const point = new Vector3();
const avoidPoint = new Vector3();
/** Reused every frame: the rectangles a label keeps clear, and where it ends up. */
const rectPool: ScreenRect[] = [];
const rects: ScreenRect[] = [];
const spot = { x: 0, y: 0 };
const onTag: OnTag = { x: 0, y: 0, spot: -1, aim: 0 };
const hold: Hold = { slide: 0, lift: 0, beside: 0 };
const besidePile = { cx: 0, cy: 0, beside: 0, front: 0, row: 0, column: 0 };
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
  r.food = undefined;
  r.held = false;
  rects[i] = r;
}

/** Lists an obstacle for the label now being placed. */
function avoidObstacle(i: number, o: Obstacle): void {
  const r = rectAt(i);
  r.left = o.left;
  r.right = o.right;
  r.top = o.top;
  r.bottom = o.bottom;
  r.soft = o.soft;
  r.food = o.food;
  r.held = o.food !== undefined && o.slot >= 0;
  rects[i] = r;
}

/** The box of a label on screen, for the one that hangs on it. */
const tagRect: ScreenRect = { left: 0, right: 0, top: 0, bottom: 0 };
function boxOf(e: TagBox, out: ScreenRect): ScreenRect {
  out.left = e.x - e.w / 2;
  out.right = e.x + e.w / 2;
  out.top = e.y - e.h;
  out.bottom = e.y;
  return out;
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
  private obstacles: ((add: AddObstacle) => void) | null = null;
  /** This frame's obstacles on screen (reused), how many there are, and a tile's width in pixels. */
  private readonly seen: Obstacle[] = [];
  private seenCount = 0;
  private tile = 0;
  /** This frame's --kc-unit of the labels, in pixels. */
  private unit = 0;
  /** The prompt, once it is placed: name tags and counts give way to it. */
  private readonly prompts: Entry[] = [];
  /** The throw label, once it is placed: the counts give way to it too, but not to a carried ring. */
  private readonly cues: Entry[] = [];
  private lastFrame = 0;
  private readonly tags: Entry[] = [];
  /** Under reduced motion no tag glides. */
  private still = prefersReducedMotion();

  constructor() {
    subscribeReducedMotion((on) => (this.still = on));
  }

  /** Says what name tags and the prompt leave in sight; it is asked every frame. Null for nothing. */
  setObstacles(list: ((add: AddObstacle) => void) | null): void {
    this.obstacles = list;
  }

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
      spot: -1,
      since: 0,
      fromX: 0,
      fromY: 0,
      walkedAt: 0,
      homeX: 0,
      homeY: 0,
      offX: 0,
      offY: 0,
      lagX: 0,
      lagY: 0,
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
      e.homeX = e.x;
      e.homeY = e.y;
      e.onScreen = point.z >= -1 && point.z <= 1 && e.x >= 0 && e.x <= width;
      if (e.onScreen && (e.group !== null || e.place !== null)) this.measure(e);
      if (e.onScreen && e.place === null) this.enlist(e);
    }
    placeInput.top = top;
    placeInput.bottom = bottom;
    placeInput.width = width;
    this.unit = 16 * layout.scale;
    this.prompts.length = 0;
    this.cues.length = 0;
    this.look(camera, width, height);
    const now = performance.now();
    // The name tags first: every other label keeps clear of them. The highest order chooses first, and
    // each of the others keeps clear of those before it.
    this.tags.length = 0;
    for (const e of this.entries.values()) {
      if (e.place?.at !== "chef") continue;
      if (e.onScreen) this.tags.push(e);
      else e.spot = -1;
    }
    this.tags.sort((a, b) => b.order - a.order);
    for (const e of this.tags) {
      this.placeLabel(e, e.place!, camera, width, height, now);
      this.enlist(e);
    }
    for (const list of this.grouped.values()) if (list.length > 1) separateTags(list);

    // The labels of a group first (the carried vessels' rings): the prompt keeps clear of them.
    for (const e of this.entries.values()) {
      if (e.place === null || !e.onScreen || e.group === null) continue;
      if (e.place.at === "chef" || e.place.at === "pile") continue;
      this.placeLabel(e, e.place, camera, width, height, now);
      this.enlist(e);
      if (e.place.at === "station" || e.place.at === "tag") this.cues.push(e);
    }
    for (const e of this.entries.values()) {
      if (e.place === null || !e.onScreen || e.group !== null) continue;
      this.placeLabel(e, e.place, camera, width, height, now);
      if (e.place.at === "station") this.prompts.push(e);
    }
    // The prompt stays at its station, so what is in its way there goes: a name tag, then a ring or the
    // throw label, then the counts.
    if (this.prompts.length > 0) {
      let moved = false;
      for (const e of this.tags) {
        if (!this.underPrompt(e)) continue;
        e.x = e.homeX;
        e.y = e.homeY;
        this.placeLabel(e, e.place!, camera, width, height, now);
        moved = true;
      }
      for (const e of this.entries.values()) {
        if (!e.onScreen || (e.place?.at !== "centred" && e.place?.at !== "tag")) continue;
        if (!moved && !this.underPrompt(e)) continue;
        e.x = e.homeX;
        e.y = e.homeY;
        this.placeLabel(e, e.place, camera, width, height, now);
      }
    }
    for (const e of this.entries.values()) {
      if (e.place?.at !== "pile" || !e.onScreen) continue;
      this.placeLabel(e, e.place, camera, width, height, now);
      if (e.onScreen) this.enlist(e);
    }

    const left = this.still ? 0 : Math.exp((this.lastFrame - now) / GLIDE_MS);
    this.lastFrame = now;
    for (const e of this.entries.values()) {
      const visible = e.onScreen && e.y >= top && e.y <= bottom;
      if (e.lagX !== 0 || e.lagY !== 0) {
        e.lagX = Math.abs(e.lagX * left) < 1 ? 0 : e.lagX * left;
        e.lagY = Math.abs(e.lagY * left) < 1 ? 0 : e.lagY * left;
        e.x = Math.round(e.x + e.lagX);
        e.y = Math.round(e.y + e.lagY);
      }
      if (visible && (e.x !== e.wx || e.y !== e.wy)) {
        e.wx = e.x;
        e.wy = e.y;
        e.el.style.setProperty("transform", `translate3d(${e.x}px, ${e.y}px, 0px)`, "important");
      }
      show(e, visible);
    }
  }

  /** Projects this frame's obstacles. */
  private look(camera: Camera, width: number, height: number): void {
    const across = (x: number) => (point.set(x, 0, 0).project(camera).x / 2) * width;
    this.tile = Math.abs(across(1) - across(0));
    this.seenCount = 0;
    this.obstacles?.((x, y, z, w, h, food, slot = -1, station = -1) => {
      point.set(x, y, z).project(camera);
      const cx = ((point.x + 1) / 2) * width;
      const cy = ((1 - point.y) / 2) * height;
      const o = (this.seen[this.seenCount++] ??= {
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        slot: -1,
        station: -1,
      });
      o.left = cx - (w / 2) * this.tile;
      o.right = cx + (w / 2) * this.tile;
      o.top = cy - (h / 2) * this.tile;
      o.bottom = cy + (h / 2) * this.tile;
      o.soft = food === null;
      o.food = food ?? undefined;
      o.slot = slot;
      o.station = station;
    });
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
    now: number,
  ): void {
    let n = 0;
    if (place.avoidSize !== undefined && place.avoid?.(avoidPoint) === true) {
      avoidPoint.project(camera);
      const cx = ((avoidPoint.x + 1) / 2) * width;
      const cy = ((1 - avoidPoint.y) / 2) * height;
      avoidBox(n++, cx, cy, place.avoidSize.w * this.tile, place.avoidSize.h * this.tile, true);
    }
    // Every name tag (already separated) is kept clear too, the label's own chef's included.
    const named = place.at === "tag" ? this.tags.find((t) => t.order === place.on) : undefined;
    for (const group of place.avoidGroups ?? NO_GROUPS) {
      const others = this.grouped.get(group);
      if (others === undefined) continue;
      for (const o of others) if (o !== e && o !== named) n = this.avoidLabel(n, o);
    }
    if (place.at !== "around" && place.at !== "station") {
      for (const o of this.prompts) n = this.avoidLabel(n, o);
    }
    if (place.at === "pile") for (const o of this.cues) n = this.avoidLabel(n, o);
    for (let i = 0; i < this.seenCount; i++) {
      const o = this.seen[i]!;
      if (o.food !== undefined && o.food < 0 && place.at !== "tag") continue;
      if (place.at === "chef") {
        // Its own chef is not in the way of it: no spot is over the face.
        if (o.food !== undefined || o.slot !== e.order) avoidObstacle(n++, o);
      } else if (place.at === "pile") {
        if (o.food !== undefined && o.slot < 0 && o.station !== place.pile?.station) {
          avoidObstacle(n++, o);
        }
      } else if (place.at === "tag" && o.food === undefined) {
        avoidObstacle(n++, o);
      } else if (
        place.avoidFood === true &&
        o.food !== undefined &&
        Math.abs((o.left + o.right) / 2 - e.x) < NEAR.x * this.tile &&
        Math.abs((o.top + o.bottom) / 2 - e.y) < NEAR.y * this.tile
      ) {
        avoidObstacle(n++, o);
      }
    }
    rects.length = n;
    placeInput.x = e.x;
    placeInput.y = e.y;
    placeInput.w = e.w;
    placeInput.h = e.h;
    const { clearance = 0 } = place;
    placeInput.clearance = Math.max(
      typeof clearance === "number" ? clearance : clearance(),
      Math.round((place.clearanceTiles ?? 0) * this.tile),
    );
    if (place.at === "chef") {
      const before = e.spot;
      if (Math.hypot(e.x - e.fromX, e.y - e.fromY) > STEP_PX) {
        e.fromX = e.x;
        e.fromY = e.y;
        e.walkedAt = now;
      }
      const pace = now - e.walkedAt < STANDS_MS ? "walking" : "standing";
      const margin = now - e.since < TAG_STAYS_MS ? Infinity : TAG_MARGIN[pace];
      e.spot = placeTag(placeInput, this.tile, before, margin, spot);
      if (e.spot !== before) e.since = now;
      const offX = spot.x - e.x;
      const offY = spot.y - e.y;
      if (before >= 0 && e.spot !== before) {
        e.lagX += e.offX - offX;
        e.lagY += e.offY - offY;
      }
      e.offX = offX;
      e.offY = offY;
      e.x = Math.round(spot.x);
      e.y = Math.round(spot.y);
      return;
    }
    if (place.at === "pile") {
      this.placeOnPile(e, place, camera, width, height);
      return;
    }
    const pointer = Math.round(0.25 * this.unit) + 2;
    const reach = Math.max(0, e.w / 2 - POINTER_END * this.unit - 1);
    if (place.at === "tag") {
      let feet = e.y + CHEF_TALL * this.tile;
      for (let i = 0; i < this.seenCount; i++) {
        const o = this.seen[i]!;
        if (o.food === undefined && o.slot === place.on) feet = o.bottom;
      }
      placeInput.clearance = pointer;
      const tag = named === undefined ? null : boxOf(named, tagRect);
      placeOnTag(placeInput, tag, feet, reach, e.spot, onTag);
      e.spot = onTag.spot;
      e.x = Math.round(onTag.x);
      e.y = Math.round(onTag.y);
      place.onPlaced?.(onTag.aim - e.x, onTag.spot === 0 || onTag.spot === 2 ? "below" : "above");
      return;
    }
    if (place.at === "station") {
      hold.slide = reach;
      hold.lift = HELD_LIFT * this.tile;
      hold.beside = Math.round(this.tile / 2) + pointer;
      placeAtStation(placeInput, hold, spot);
      const dx = e.x - spot.x;
      const aside = dx < 0 ? "left" : "right";
      place.onPlaced?.(dx, Math.abs(dx) > e.w / 2 ? aside : spot.y <= e.y ? "below" : "above");
      e.x = Math.round(spot.x);
      e.y = Math.round(spot.y);
      return;
    }
    if (place.at === "centred") placeCentred(placeInput, spot);
    else placePrompt(placeInput, spot);
    e.x = spot.x;
    e.y = spot.y;
  }

  private underPrompt(e: Entry): boolean {
    const down = e.place?.at === "centred" ? e.h / 2 : 0;
    for (const p of this.prompts) {
      const apart = Math.abs(p.x - e.x) >= (p.w + e.w) / 2;
      if (!apart && p.y - p.h < e.y + down && e.y + down - e.h < p.y) return true;
    }
    return false;
  }

  /** Lists another label for the one now being placed. */
  private avoidLabel(i: number, o: Entry): number {
    avoidBox(i, o.x, o.place?.at === "centred" ? o.y : o.y - o.h / 2, o.w, o.h, false);
    return i + 1;
  }

  /** Moves a count of dishes to the best free side of its station, and hides it where there is none. */
  private placeOnPile(
    e: Entry,
    place: Placement,
    camera: Camera,
    width: number,
    height: number,
  ): void {
    const { pile } = place;
    if (pile === undefined || !pile.middle(point)) return;
    point.project(camera);
    besidePile.cx = ((point.x + 1) / 2) * width;
    besidePile.cy = ((1 - point.y) / 2) * height;
    besidePile.beside = COUNT_BESIDE * this.tile + 1;
    besidePile.front = COUNT_FRONT * this.tile;
    besidePile.row = 0;
    besidePile.column = 0;
    if (pile.other(point)) {
      point.project(camera);
      besidePile.column = ((point.x + 1) / 2) * width > e.x ? -0.5 : 0.5;
      besidePile.row = ((1 - point.y) / 2) * height > e.y ? -0.5 : 0.5;
    }
    const before = e.spot;
    e.spot = placeCount(placeInput, pile.spots, besidePile, spot);
    if (e.spot < 0) {
      e.onScreen = false;
      return;
    }
    const x = Math.round(spot.x);
    const y = Math.round(spot.y);
    if (before >= 0 && before !== e.spot) {
      e.lagX += e.offX - (x - e.x);
      e.lagY += e.offY - (y - e.y);
    }
    e.offX = x - e.x;
    e.offY = y - e.y;
    e.x = x;
    e.y = y;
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
