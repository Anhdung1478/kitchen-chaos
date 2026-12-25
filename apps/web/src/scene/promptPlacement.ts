// Where the labels that must not be covered sit on screen: the action prompt, relative to the station
// it names, and the ring of a carried vessel. Pure screen-space arithmetic: scene/anchors.ts calls it
// once per frame with the projected points.

/** A rectangle on screen, in CSS pixels. */
export interface ScreenRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /**
   * True for something better left visible but drawn under the labels (the acting chef). A name tag
   * is painted over them, so a label is never put where one is while there is any other place.
   */
  soft?: boolean;
  /** For something to eat, or that holds it: how much it matters that a name tag leaves it in sight. */
  food?: number;
  /** For food in a hand: a name tag goes away from it at once. */
  held?: boolean;
}

export interface PlaceInput {
  /** The label's point: the centre of the target's progress ring, or of the label itself. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Space kept between the target point and the prompt: the ring's radius and a gap. */
  clearance: number;
  /** What must stay visible: the acting chef (soft) and every chef's name tag. Empty for nothing. */
  avoid: readonly ScreenRect[];
  /** The HUD bands and the window width the label must stay inside. */
  top: number;
  bottom: number;
  width: number;
}

/** How far a prompt may go and still be at its station (CSS pixels). */
export interface Hold {
  /** Sideways from the middle of the station: its pointer still reaches it. */
  slide: number;
  /** Further up or down than its usual two places: past a pile on the station itself. */
  lift: number;
  /** From the middle of the station to a prompt beside it. */
  beside: number;
}

const SIDE_GAP = 4;
/** Space left between a label and the name tag it was moved clear of. */
export const TAG_GAP = 4;

/** What a spot costs: out of the bands is worst, then a tag, then food, then the chef, then the distance. */
const OUTSIDE = 1e10;
const HARD = 1e8;
const FOOD = 1e6;
/** What is in a hand moves and is what a player looks at: sooner over two counters than over that. */
const IN_HAND = 3e6;
const SOFT = 1e5;
/** A prompt beside its station rather than over or under it: sooner than over food, later than over the chef. */
const BESIDE = 3e5;

/** The best spot so far (reused: nothing is allocated per frame). */
const best = { x: 0, y: 0, cost: 0 };

function clampX(p: PlaceInput, x: number): number {
  const half = p.w / 2;
  return Math.min(Math.max(x, half + SIDE_GAP), p.width - half - SIDE_GAP);
}

/** Weighs the label with its bottom centre at (x, y), which is `away` pixels from where it belongs. */
function consider(p: PlaceInput, x: number, y: number, away: number): void {
  const half = p.w / 2;
  let cost = away;
  if (y - p.h < p.top || y > p.bottom) cost += OUTSIDE;
  for (const r of p.avoid) {
    if (x + half > r.left && x - half < r.right && y > r.top && y - p.h < r.bottom) {
      if (r.soft === true) cost += SOFT;
      else cost += r.food === undefined ? HARD : r.held === true ? IN_HAND : FOOD;
    }
  }
  if (cost >= best.cost) return;
  best.x = x;
  best.y = y;
  best.cost = cost;
}

/** Weighs a height, in line with the label's point and moved sideways past each tag. */
function considerRow(p: PlaceInput, y: number, away: number): void {
  const x = clampX(p, p.x);
  consider(p, x, y, away);
  const half = p.w / 2;
  for (const r of p.avoid) {
    if (r.soft === true || r.food !== undefined) continue;
    const left = clampX(p, r.left - TAG_GAP - half);
    const right = clampX(p, r.right + TAG_GAP + half);
    consider(p, left, y, away + Math.abs(left - x));
    consider(p, right, y, away + Math.abs(right - x));
  }
}

/**
 * The prompt's bottom-centre point. Above the target by default, below it when that covers less. Where
 * a name tag or food is in the way of both, the nearest place clear of it: just above or below it, or
 * beside a tag. Inside the bands beats outside them, covering no tag beats covering one, then food,
 * then the chef, and a tie stays above. Writes into `out` (no allocation).
 */
export function placePrompt(p: PlaceInput, out = { x: 0, y: 0 }): { x: number; y: number } {
  const above = p.y - p.clearance;
  const below = p.y + p.clearance + p.h;
  best.cost = Infinity;
  consider(p, clampX(p, p.x), above, 0);
  if (best.cost > 0) {
    considerRow(p, above, 0);
    considerRow(p, below, 0);
    for (const r of p.avoid) {
      if (r.soft === true) continue;
      const over = r.top - TAG_GAP;
      const under = r.bottom + TAG_GAP + p.h;
      if (over < above) considerRow(p, over, above - over);
      if (under > below) considerRow(p, under, under - below);
    }
  }
  out.x = best.x;
  out.y = best.y;
  return out;
}

/** Weighs a height for a prompt that stays at its station: in line with it, or as far aside as `hold` lets it. */
function considerHeld(p: PlaceInput, hold: Hold, y: number, away: number): void {
  const x = clampX(p, p.x);
  consider(p, x, y, away);
  const half = p.w / 2;
  for (const r of p.avoid) {
    if (r.soft === true) continue;
    const left = clampX(p, r.left - TAG_GAP - half);
    const right = clampX(p, r.right + TAG_GAP + half);
    if (Math.abs(left - p.x) <= hold.slide) consider(p, left, y, away + Math.abs(left - x));
    if (Math.abs(right - p.x) <= hold.slide) consider(p, right, y, away + Math.abs(right - x));
  }
}

/**
 * The bottom centre of a prompt that never leaves its station: over or under it, clear of what is piled
 * on it, or beside it where both would cover food. When everything there is taken it covers the least of
 * it, and the other labels give way. Writes into `out` (no allocation).
 */
export function placeAtStation(
  p: PlaceInput,
  hold: Hold,
  out = { x: 0, y: 0 },
): { x: number; y: number } {
  const above = p.y - p.clearance;
  const below = p.y + p.clearance + p.h;
  best.cost = Infinity;
  consider(p, clampX(p, p.x), above, 0);
  if (best.cost > 0) {
    considerHeld(p, hold, above, 0);
    considerHeld(p, hold, below, 0);
    for (const r of p.avoid) {
      // What is piled on the station itself is round its point.
      const own = r.left < p.x && p.x < r.right && r.top < p.y && p.y < r.bottom;
      if (r.food === undefined || !own) continue;
      const over = above - (r.top - TAG_GAP);
      const under = r.bottom + TAG_GAP + p.h - below;
      if (over > 0 && over <= hold.lift) considerHeld(p, hold, above - over, over);
      if (under > 0 && under <= hold.lift) considerHeld(p, hold, below + under, under);
    }
    const left = p.x - hold.beside - p.w / 2;
    const right = p.x + hold.beside + p.w / 2;
    if (clampX(p, left) === left) consider(p, left, p.y + p.h / 2, BESIDE);
    if (clampX(p, right) === right) consider(p, right, p.y + p.h / 2, BESIDE);
  }
  out.x = best.x;
  out.y = best.y;
  return out;
}

/** What a spot of the throw label costs: over a chef (the catcher's own face too), then over food. */
const OVER_FOOD = 1e3;
/** The side it is on now is left only for something that much better: it does not flutter as the catcher walks. */
const STAYS = 5e3;

/** Where the throw label went: 0 over the name tag, 1 under it, 2 over the head, 3 under the feet. */
export interface OnTag {
  x: number;
  y: number;
  spot: number;
  /** What the pointer aims at. */
  aim: number;
}

/** Weighs the throw label at a height with its middle at `x`, for a spot whose own middle is `at`. */
function considerOnTag(
  p: PlaceInput,
  at: number,
  slide: number,
  x: number,
  y: number,
  base: number,
): void {
  if (Math.abs(x - at) > slide) return;
  const half = p.w / 2;
  let cost = base + Math.abs(x - at);
  if (y - p.h < p.top || y > p.bottom) cost += OUTSIDE;
  for (const r of p.avoid) {
    if (x + half <= r.left || x - half >= r.right || y <= r.top || y - p.h >= r.bottom) continue;
    cost += r.soft === true ? SOFT : r.food !== undefined ? OVER_FOOD : HARD;
  }
  if (cost >= best.cost) return;
  best.x = x;
  best.cost = cost;
}

/**
 * The bottom centre of the throw label: on the catcher's name tag, over it or under it, or else at the
 * catcher's feet where the tag is not, or over the head where there is no tag; never further off. `p` has the point over the
 * catcher's head, `feet` is the catcher's lower edge on screen, `slide` how far the pointer can be from
 * the middle of the label and `now` the spot it has (-1 for none).
 */
export function placeOnTag(
  p: PlaceInput,
  tag: ScreenRect | null,
  feet: number,
  slide: number,
  now: number,
  out: OnTag,
): void {
  const half = p.w / 2;
  let least = Infinity;
  for (let i = 0; i < 4; i++) {
    let at = p.x;
    let y = i === 3 ? feet + p.clearance + p.h : p.y - p.clearance;
    if (i < 2) {
      if (tag === null) continue;
      // At the end of the tag that is next to the catcher, or over its middle.
      const end = Math.min(half, (tag.right - tag.left) / 2);
      at = Math.min(Math.max(p.x, tag.left + end), tag.right - end);
      y = i === 0 ? tag.top - p.clearance : tag.bottom + p.clearance + p.h;
    } else if (tag !== null && (i === 2 || (tag.top < y && tag.bottom > y - p.h))) continue;
    const base = i * 20 - (i === now ? STAYS : 0);
    best.cost = Infinity;
    considerOnTag(p, at, slide, clampX(p, at), y, base);
    for (const r of p.avoid) {
      considerOnTag(p, at, slide, clampX(p, r.left - 1 - half), y, base);
      considerOnTag(p, at, slide, clampX(p, r.right + 1 + half), y, base);
    }
    if (best.cost >= least) continue;
    least = best.cost;
    out.x = best.x;
    out.y = y;
    out.spot = i;
    out.aim = at;
  }
}

/** A place of a count: over its pile, at a side of the station, or on the station's front. */
export interface PileSpot {
  at: "over" | "left" | "right" | "front";
  /** For a side: that much higher (-1) or lower (1), past a prompt that hangs there. */
  past?: -1 | 1;
  /** The cheapest that covers nothing wins; below 1. */
  cost: number;
}

/** What a count must not touch: the prompt, another count, the edge of the kitchen's part of the window. */
const TAKEN = 1000;
/**
 * And what it had better not: what lies on or is painted on another station. A count that had to leave
 * its place hides no more of that than its edge: it is then not shown.
 */
const PICTURE = 10;
const EDGE_ONLY = 1 + PICTURE * 0.2;

/**
 * The place of a count of dishes, as an index into its `spots`, or -1 where each of them is taken: it is
 * then not shown. `p` has the bottom centre of a count over its pile, (cx, cy) is the middle of the
 * station's top, `beside` how far its sides are from there and `front` how far its front edge. `row` and
 * `column` are half of a step up or down, and aside, for the one of two counts. Writes the bottom centre.
 */
export function placeCount(
  p: PlaceInput,
  spots: readonly PileSpot[],
  station: { cx: number; cy: number; beside: number; front: number; row: number; column: number },
  out: { x: number; y: number },
): number {
  let chosen = -1;
  let least = TAKEN;
  let sent = false;
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i]!;
    let { x, y } = p;
    if (s.at === "front") {
      x = station.cx + station.column * (p.w + 2);
      y = station.cy + station.front + p.h;
    } else if (s.at !== "over") {
      x = station.cx + (s.at === "left" ? -1 : 1) * (station.beside + p.w / 2);
      y = station.cy + p.h / 2;
      if (s.past === undefined) y += station.row * (p.h + 1);
      else y += s.past * Math.max(p.h + 2, station.beside);
    }
    // Of two counts the upper one goes up, and the lower one down.
    let cost = s.cost + (s.past !== undefined && s.past * station.row < 0 ? 0.05 : 0);
    if (y - p.h < p.top || y > p.bottom || x - p.w / 2 < 0 || x + p.w / 2 > p.width) cost += TAKEN;
    for (const r of p.avoid) {
      const share = covered(r, x, y, p.w, p.h);
      if (share > 0) cost += r.food === undefined ? TAKEN : PICTURE * (TOUCH + share);
    }
    if (cost >= TAKEN) sent = true;
    if (cost >= least) continue;
    least = cost;
    chosen = i;
    out.x = x;
    out.y = y;
  }
  return sent && least > EDGE_ONLY ? -1 : chosen;
}

/**
 * The centre of a label that belongs right on its point (a carried vessel's ring): there, or at the
 * nearest place clear of every name tag. Writes into `out` (no allocation).
 */
export function placeCentred(p: PlaceInput, out = { x: 0, y: 0 }): { x: number; y: number } {
  const own = p.y + p.h / 2;
  best.cost = Infinity;
  considerRow(p, own, 0);
  if (best.cost > 0) {
    for (const r of p.avoid) {
      if (r.soft === true) continue;
      const over = r.top - TAG_GAP;
      const under = r.bottom + TAG_GAP + p.h;
      considerRow(p, over, Math.abs(own - over));
      considerRow(p, under, Math.abs(own - under));
    }
  }
  out.x = best.x;
  out.y = best.y - p.h / 2;
  return out;
}

/** What a name tag keeps out of the way of, besides food: another tag, and another chef. */
const OVER_TAG = 40;
const OVER_CHEF = 1.5;
const OUT_OF_BAND = 60;
/** Even the edge of a tag on food counts, as much as this share of it. */
const TOUCH = 0.15;
/** A tag that has to leave takes only a place that is this much better. */
const BETTER = 0.4;
/**
 * How much better a place must be for a tag that need not leave its own. For a chef who stands: more
 * than the edge of food on a counter and the dearest place together, so that a touch does not move it.
 * For one who walks past, nearly the whole of such food.
 */
export const TAG_MARGIN = { standing: 1.5, walking: 6 } as const;
/** And how long it stays there in any case. */
export const TAG_STAYS_MS = 1500;

/**
 * Where a name tag may be, from its place over the chef's head: `dx` and `dy` in tiles, and in widths
 * and heights of the tag itself. The first that covers nothing wins, or else the one that covers least.
 */
const TAG_SPOTS = [
  // Over the head, and over what the chef holds up.
  { dx: 0, w: 0, dy: 0, h: 0, cost: 0 },
  // Under the feet, for a chef who works at the counter behind.
  { dx: 0, w: 0, dy: 1.74, h: 1, cost: 0.1 },
  // Beside the chef.
  { dx: 0.46, w: 0.5, dy: 1.05, h: 0, cost: 0.2 },
  { dx: -0.46, w: -0.5, dy: 1.05, h: 0, cost: 0.2 },
  // Under the feet and aside.
  { dx: 0.3, w: 0.5, dy: 1.74, h: 1, cost: 0.25 },
  { dx: -0.3, w: -0.5, dy: 1.74, h: 1, cost: 0.25 },
  // Over the counter behind.
  { dx: 0, w: 0, dy: -0.52, h: 0, cost: 0.3 },
] as const;

/** The share of a rectangle that a tag with its bottom centre at (x, y) covers. */
function covered(r: ScreenRect, x: number, y: number, w: number, h: number): number {
  const across = Math.min(r.right, x + w / 2) - Math.max(r.left, x - w / 2);
  const down = Math.min(r.bottom, y) - Math.max(r.top, y - h);
  if (across <= 0 || down <= 0) return 0;
  return (across * down) / ((r.right - r.left) * (r.bottom - r.top));
}

/** Reused: nothing is allocated per frame. */
const tried = { x: 0, y: 0, cost: 0, overHeld: false };

/** Weighs the spot `i` of a name tag, into `tried`. */
function tryTagSpot(p: PlaceInput, tile: number, i: number): void {
  const s = TAG_SPOTS[i] ?? TAG_SPOTS[0];
  tried.x = clampX(p, p.x + s.dx * tile + s.w * p.w);
  tried.y = p.y + s.dy * tile + s.h * p.h;
  tried.cost = s.cost;
  tried.overHeld = false;
  if (tried.y - p.h < p.top || tried.y > p.bottom) tried.cost += OUT_OF_BAND;
  for (const r of p.avoid) {
    const share = covered(r, tried.x, tried.y, p.w, p.h);
    if (share === 0) continue;
    if (r.held === true) tried.overHeld = true;
    if (r.soft === true) tried.cost += OVER_CHEF * share;
    else if (r.food !== undefined) tried.cost += r.food * (TOUCH + share);
    else tried.cost += OVER_TAG;
  }
}

/**
 * The place of a chef's name tag, as an index into its spots: where it covers no food, in a hand or on
 * a counter, no other tag and no other chef. `p` has the bottom centre of the first spot, `tile` is a
 * tile's width on screen, `now` the spot the tag has (-1 for none). It keeps that one while no other is
 * better by `margin`, unless food in a hand or another tag is there. Writes the bottom centre into `out`.
 */
export function placeTag(
  p: PlaceInput,
  tile: number,
  now: number,
  margin: number,
  out: { x: number; y: number },
): number {
  let chosen = 0;
  let least = Infinity;
  if (now >= 0) {
    tryTagSpot(p, tile, now);
    const must = tried.overHeld || tried.cost >= OVER_TAG;
    chosen = now;
    least = tried.cost - (must ? BETTER : margin);
    out.x = tried.x;
    out.y = tried.y;
  }
  for (let i = 0; i < TAG_SPOTS.length && least > 0; i++) {
    if (i === now) continue;
    tryTagSpot(p, tile, i);
    if (tried.cost >= least) continue;
    least = tried.cost;
    chosen = i;
    out.x = tried.x;
    out.y = tried.y;
  }
  return chosen;
}
