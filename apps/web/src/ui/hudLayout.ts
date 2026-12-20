// The one place that says how much of the window the match HUD occupies. The Hud sets these numbers
// as CSS variables on its root and the camera fit keeps the same band clear, so the two cannot
// drift apart. The sizes of the pieces (card, cluster) are checked against the CSS by a test.

/** The order card's own size (OrderCard.module.css `.card`). */
export const HUD_CARD = { width: 168, height: 136 } as const;
/** Inside the card: its padding and border (OrderCard.module.css), in the card's own pixels. */
export const CARD_PADDING = 8;
export const CARD_BORDER = 3;
/** How far a state badge sticks out past the right edge of an ingredient cell. */
export const BADGE_OVERHANG = 6;
/** Ingredient cell size and gap on the order card; five components need the tighter pair. */
const CELL = 32;
const CELL_GAP = 4;
const TIGHT_GAP = 2;

/**
 * The size of the ingredient cells and the gap between them for a card with `count` components,
 * so that the whole row, with the last cell's badges, stays inside the card. The card is zoomed as
 * a whole in the small layout, so the numbers are the same at every HUD size.
 */
export function componentRow(count: number): { cell: number; gap: number } {
  const room = HUD_CARD.width - 2 * (CARD_PADDING + CARD_BORDER) - BADGE_OVERHANG;
  const n = Math.max(1, count);
  if (n * CELL + (n - 1) * CELL_GAP <= room) return { cell: CELL, gap: CELL_GAP };
  return { cell: Math.min(CELL, Math.floor((room - (n - 1) * TIGHT_GAP) / n)), gap: TIGHT_GAP };
}

/** The top-right cluster (timer, connection, gear, score, combo). */
export const HUD_CLUSTER = { width: 304, height: 104 } as const;
/** Space between order cards (before scaling), and the room a "+N" chip takes. */
const CARD_GAP = 8;
const MORE_CHIP = 52;
/** Space between the queue and the cluster. */
const QUEUE_GAP = 12;
/** Space kept between the HUD's lowest edge and the camera's frame. */
const BAND_GAP = 4;

/** Windows this narrow or this short get the small layout (the same test for the CSS and the fit). */
export const SMALL_MAX_WIDTH = 900;
export const SMALL_MAX_HEIGHT = 480;
/** Windows this short (640×360 and below) get the compact variant of the small layout. */
export const COMPACT_MAX_HEIGHT = 400;

export interface Viewport {
  width: number;
  height: number;
}

export interface HudLayout {
  size: "normal" | "small";
  /** Zoom of the cards and the cluster. */
  scale: number;
  /** Distance from the window's top edge to the cards and the cluster. */
  top: number;
  side: number;
  bottom: number;
  /** The height at the top the camera keeps clear: it reaches just below the lowest HUD piece. */
  band: number;
  /** A short window: the HUD takes less of the height, name tags and toasts are tighter. */
  compact: boolean;
}

function layout(
  size: HudLayout["size"],
  scale: number,
  top: number,
  side: number,
  bottom: number,
  compact = false,
): HudLayout {
  const tallest = Math.max(HUD_CARD.height, HUD_CLUSTER.height) * scale;
  return { size, scale, top, side, bottom, band: Math.ceil(top + tallest + BAND_GAP), compact };
}

const NORMAL: HudLayout = layout("normal", 1, 12, 24, 24);
const SMALL: HudLayout = layout("small", 0.6, 8, 12, 12);
// 640×360: the band is 85 px (23.6 % of the height) where SMALL's is 94 px (26.1 %).
const COMPACT: HudLayout = layout("small", 0.55, 6, 12, 12, true);

export function isSmallViewport(v: Viewport): boolean {
  return v.width <= SMALL_MAX_WIDTH || v.height <= SMALL_MAX_HEIGHT;
}

export function hudLayoutFor(v: Viewport): HudLayout {
  if (!isSmallViewport(v)) return NORMAL;
  return v.height <= COMPACT_MAX_HEIGHT ? COMPACT : SMALL;
}

/** Space between the HUD band and the first toast shown during a match. */
export const TOAST_GAP = 8;
/**
 * A one-line toast in the compact layout (Toast.module.css `.compact`): the 28 px close button plus
 * the outline above and below. 34 px is what the controls hint strip takes at the bottom edge.
 */
export const TOAST_COMPACT_HEIGHT = 34;
/** Space between two toasts (Toast.module.css `.host` gap, `--kc-space-2`). */
export const TOAST_STACK_GAP = 8;

/**
 * Where the toasts of a match sit. In a window with room they hang below the HUD band (the order
 * cards and the score cluster). A compact window (640×360) has no free band: the toast would cover
 * the kitchen's back row and a name tag there. Its single toast sits on the bottom edge instead, in
 * the strip the controls hint uses (the HUD's own bottom margin up), over the floor apron below the
 * kitchen on the three levels, and clear of the order cards and the timer.
 */
export function toastDock(v: Viewport): { edge: "top" | "bottom"; offset: number } {
  const l = hudLayoutFor(v);
  return l.compact
    ? { edge: "bottom", offset: l.bottom }
    : { edge: "top", offset: l.band + TOAST_GAP };
}

/** The narrowest compact toast worth showing in the HUD band (a one-line message, ellipsised). */
export const TOAST_BAND_MIN_WIDTH = 200;

/**
 * While the controls hint is on screen (the first 20 s of a match, about 530 px wide at 640×360,
 * where the bottom strip is theirs) the compact toast must not cover it. It goes to the top, into
 * the HUD band's free stretch between the last order card (`cardsRight`, 0 with no card) and the
 * score cluster, level with the cards' top edge: clear of the cards, the timer and the kitchen.
 * Where that stretch is narrower than TOAST_BAND_MIN_WIDTH (three or more cards at 640 px wide)
 * there is no such room and the toast keeps the bottom strip.
 */
export function toastInBand(
  v: Viewport,
  cardsRight: number,
): { top: number; left: number; right: number } | null {
  const l = hudLayoutFor(v);
  const left = Math.max(l.side, cardsRight + TOAST_GAP);
  const clusterLeft = v.width - l.side - l.scale * HUD_CLUSTER.width;
  const right = Math.ceil(v.width - (clusterLeft - TOAST_GAP));
  return v.width - right - left >= TOAST_BAND_MIN_WIDTH ? { top: l.top, left, right } : null;
}

/**
 * How many toasts a match window shows at once: all of them, except in a compact window, where the
 * one slot on the bottom edge shows the newest (an error first). Two would stack up into the kitchen.
 */
export function toastCapFor(v: Viewport): number {
  return hudLayoutFor(v).compact ? 1 : Number.POSITIVE_INFINITY;
}

/** The share of the window's height the camera may use. */
export function usableShare(v: Viewport): number {
  const l = hudLayoutFor(v);
  return v.height > 0 ? (v.height - l.band - l.bottom) / v.height : 0;
}

/**
 * How many of `total` order cards fit between the left edge and the cluster. The oldest (leftmost,
 * the most urgent) are kept; when some are cut, room is left for a "+N" chip. At least one is shown.
 */
export function visibleOrderCount(total: number, v: Viewport): number {
  if (total <= 0) return 0;
  const l = hudLayoutFor(v);
  const free = (v.width - 2 * l.side - l.scale * HUD_CLUSTER.width - QUEUE_GAP) / l.scale;
  const width = (n: number, chip: number) => n * HUD_CARD.width + (n - 1) * CARD_GAP + chip;
  if (width(total, 0) <= free) return total;
  let n = total - 1;
  while (n > 1 && width(n, MORE_CHIP) > free) n -= 1;
  return Math.max(1, n);
}
