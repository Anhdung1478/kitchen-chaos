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
  /** Where the chef who acts is drawn, or null when there is none to keep clear. */
  avoid: ScreenRect | null;
  /** The HUD bands and the window width the prompt must stay inside. */
  top: number;
  bottom: number;
  width: number;
}

const SIDE_GAP = 4;

/**
 * The prompt's bottom-centre point. Above the target by default; below it when above would hit the
 * chef or the top HUD band. A spot inside the bands beats one that avoids the chef; when neither
 * is clear the prompt stays above.
 */
export function placePrompt(p: PlaceInput): { x: number; y: number } {
  const half = p.w / 2;
  const x = Math.min(Math.max(p.x, half + SIDE_GAP), p.width - half - SIDE_GAP);
  const spots = [p.y - p.clearance, p.y + p.clearance + p.h];
  const fits = (y: number) => y - p.h >= p.top && y <= p.bottom;
  const clear = (y: number) =>
    p.avoid === null ||
    x + half <= p.avoid.left ||
    x - half >= p.avoid.right ||
    y <= p.avoid.top ||
    y - p.h >= p.avoid.bottom;
  const [above, below] = spots as [number, number];
  const chosen =
    [above, below].find((y) => fits(y) && clear(y)) ?? [above, below].find((y) => fits(y)) ?? above;
  return { x, y: chosen };
}
