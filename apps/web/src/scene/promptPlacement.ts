// Where the action prompt sits on screen, relative to the station it names. Pure screen-space
// arithmetic: scene/anchors.ts calls it once per frame with the projected points.

/** A rectangle on screen, in CSS pixels. */
export interface ScreenRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PlaceInput {
  /** The target's point (the centre of its progress ring) and the prompt's size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Space kept between the target point and the prompt: the ring's radius and a gap. */
  clearance: number;
  /** What must stay visible: the acting chef and every chef's name tag. Empty for nothing. */
  avoid: readonly ScreenRect[];
  /** The HUD bands and the window width the prompt must stay inside. */
  top: number;
  bottom: number;
  width: number;
}

const SIDE_GAP = 4;

/**
 * The prompt's bottom-centre point. Above the target by default; below it when above is the
 * worse spot. A spot inside the bands beats one outside them; between two spots inside the bands
 * the one that covers fewer of the `avoid` rectangles wins, and a tie stays above. When neither
 * is inside the bands the prompt stays above. Writes into `out` (no allocation).
 */
export function placePrompt(p: PlaceInput, out = { x: 0, y: 0 }): { x: number; y: number } {
  const half = p.w / 2;
  const x = Math.min(Math.max(p.x, half + SIDE_GAP), p.width - half - SIDE_GAP);
  const above = p.y - p.clearance;
  const below = p.y + p.clearance + p.h;
  const fitsAbove = above - p.h >= p.top && above <= p.bottom;
  const fitsBelow = below - p.h >= p.top && below <= p.bottom;
  let chosen = above;
  if (fitsAbove && fitsBelow) {
    if (covered(p, x, below) < covered(p, x, above)) chosen = below;
  } else if (fitsBelow) {
    chosen = below;
  }
  out.x = x;
  out.y = chosen;
  return out;
}

/** How many of the rectangles a prompt with its bottom centre at (x, y) would cover. */
function covered(p: PlaceInput, x: number, y: number): number {
  const half = p.w / 2;
  let n = 0;
  for (const r of p.avoid) {
    if (x + half > r.left && x - half < r.right && y > r.top && y - p.h < r.bottom) n += 1;
  }
  return n;
}
