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

/** What a spot costs: out of the bands is worst, then a tag, then the chef, then the distance. */
const OUTSIDE = 1e10;
const HARD = 1e8;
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
      cost += r.soft === true ? SOFT : HARD;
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
    if (r.soft === true) continue;
    const left = clampX(p, r.left - TAG_GAP - half);
    const right = clampX(p, r.right + TAG_GAP + half);
    consider(p, left, y, away + Math.abs(left - x));
    consider(p, right, y, away + Math.abs(right - x));
  }
}

/**
 * The prompt's bottom-centre point. Above the target by default, below it when that covers less. Where
 * a name tag is in the way of both, the nearest place clear of it: just above or below the tag, or
 * beside it. Inside the bands beats outside them, covering no tag beats covering one, covering the
 * chef comes last, and a tie stays above. Writes into `out` (no allocation).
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
