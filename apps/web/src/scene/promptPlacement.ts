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

const SIDE_GAP = 4;
/** Space left between a label and the name tag it was moved clear of. */
export const TAG_GAP = 4;

/** What a spot costs: out of the bands is worst, then a tag, then food, then the chef, then the distance. */
const OUTSIDE = 1e10;
const HARD = 1e8;
const FOOD = 1e6;
const SOFT = 1e5;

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
      cost += r.soft === true ? SOFT : r.food !== undefined ? FOOD : HARD;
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
/** A tag changes its place only for one that is this much better: it must not hop about. */
const SETTLED = 0.4;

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

/** The bottom centre of the spot `i` of a name tag (placeTag). Writes into `out`. */
export function tagSpot(
  p: PlaceInput,
  tile: number,
  i: number,
  out: { x: number; y: number },
): void {
  const s = TAG_SPOTS[i] ?? TAG_SPOTS[0];
  out.x = clampX(p, p.x + s.dx * tile + s.w * p.w);
  out.y = p.y + s.dy * tile + s.h * p.h;
}

/** Reused: nothing is allocated per frame. */
const tried = { x: 0, y: 0 };

/**
 * The place of a chef's name tag, as an index into its spots: where it covers no food, in a hand or on
 * a counter, no other tag and no other chef. `p` has the bottom centre of the first spot, `tile` is a
 * tile's width on screen, `now` the spot the tag has (-1 for none). Writes the bottom centre into `out`.
 */
export function placeTag(
  p: PlaceInput,
  tile: number,
  now: number,
  out: { x: number; y: number },
): number {
  let chosen = 0;
  let least = Infinity;
  TAG_SPOTS.forEach((s, i) => {
    tagSpot(p, tile, i, tried);
    const { x, y } = tried;
    let cost = s.cost - (i === now ? SETTLED : 0);
    if (y - p.h < p.top || y > p.bottom) cost += OUT_OF_BAND;
    for (const r of p.avoid) {
      const share = covered(r, x, y, p.w, p.h);
      if (share === 0) continue;
      cost +=
        r.soft === true
          ? OVER_CHEF * share
          : r.food !== undefined
            ? r.food * (TOUCH + share)
            : OVER_TAG;
    }
    if (cost >= least) return;
    least = cost;
    chosen = i;
    out.x = x;
    out.y = y;
  });
  return chosen;
}
