// The one place that says how much of the window the match HUD occupies. The Hud sets these numbers
// as CSS variables on its root and the camera fit keeps the same band clear, so the two cannot
// drift apart. The sizes of the pieces (card, cluster) are checked against the CSS by a test.

/** The order card's own size (OrderCard.module.css `.card`), like every size here at scale 1. */
export const HUD_CARD = { width: 204, height: 124 } as const;
/** Inside the card: its side padding and border (OrderCard.module.css), in the card's own pixels. */
export const CARD_PADDING = 7;
export const CARD_TOP = 6;
export const CARD_BORDER = 1.5;
/** Ingredient cell and gap on the order card: large for up to three components, tighter for more. */
const CELL = 56;
const CELL_GAP = 8;
const TIGHT_CELL = 44;
const TIGHT_GAP = 3;
/** The step glyphs under a picture: their size in a large cell and in a tight one. */
export const STEP_GLYPH = { roomy: 18, tight: 16 } as const;

/**
 * The size of the ingredient cells and the gap between them for a card with `count` components,
 * so that the whole row stays inside the card. The card is zoomed as a whole, so the numbers are
 * the same at every HUD size.
 */
export function componentRow(count: number): { cell: number; gap: number; glyph: number } {
  const room = HUD_CARD.width - 2 * (CARD_PADDING + CARD_BORDER);
  const n = Math.max(1, count);
  if (n * CELL + (n - 1) * CELL_GAP <= room)
    return { cell: CELL, gap: CELL_GAP, glyph: STEP_GLYPH.roomy };
  return {
    cell: Math.min(TIGHT_CELL, Math.floor((room - (n - 1) * TIGHT_GAP) / n)),
    gap: TIGHT_GAP,
    glyph: STEP_GLYPH.tight,
  };
}

/**
 * The same for the order card, whose cells are wider: 60 px for a dish of up to three parts and 44 for
 * more, less where the row would not fit (in quarter pixels).
 */
export function ticketRow(count: number): { cell: number; gap: number; glyph: number } {
  const room = HUD_CARD.width - 2 * (CARD_PADDING + CARD_BORDER);
  const n = Math.max(1, count);
  const fit = Math.floor(((room - (n - 1) * TICKET_GAP) / n) * 4) / 4;
  return { cell: Math.min(n <= 3 ? 60 : 44, fit), gap: TICKET_GAP, glyph: TICKET_GLYPH };
}
const TICKET_GAP = 4;
const TICKET_GLYPH = 15;

/** The top-right cluster (clock, settings, connection, score, combo). */
export const HUD_CLUSTER = { width: 176, height: 124 } as const;
/** Space between order cards, and the room a "+N" chip takes. */
export const CARD_GAP = 6;
export const MORE_CHIP = 52;
/** Space between the queue and the cluster. */
export const QUEUE_GAP = 12;
/** Space kept between the HUD's lowest edge and the camera's frame. */
const BAND_GAP = 4;
/** The HUD's distance from the window's edges. */
const INSET = { top: 12, side: 24, bottom: 24 } as const;

/** The window the sizes are drawn for, and how far the HUD shrinks and grows with it. */
const REFERENCE = { width: 1280, height: 720 } as const;
const MIN_SCALE = 0.55;
const MAX_SCALE = 1.5;

/** Windows this narrow or this short count as small (`data-size` on the HUD's root). */
export const SMALL_MAX_WIDTH = 900;
export const SMALL_MAX_HEIGHT = 480;
/** Windows this short (640×360 and below) have tighter name tags and one toast at a time. */
export const COMPACT_MAX_HEIGHT = 400;

export interface Viewport {
  width: number;
  height: number;
}

export interface HudLayout {
  size: "normal" | "small";
  /** Zoom of everything in the HUD, and of the labels in the world. */
  scale: number;
  /** Distance from the window's top edge to the cards and the cluster. */
  top: number;
  side: number;
  bottom: number;
  /** The height at the top the camera keeps clear: it reaches just below the lowest HUD piece. */
  band: number;
  /** A short window: name tags and toasts are tighter. */
  compact: boolean;
}

export function isSmallViewport(v: Viewport): boolean {
  return v.width <= SMALL_MAX_WIDTH || v.height <= SMALL_MAX_HEIGHT;
}

/** The HUD grows and shrinks with the window as one piece: five cards and the cluster fill 16:9. */
export function hudLayoutFor(v: Viewport): HudLayout {
  const fit = Math.min(v.width / REFERENCE.width, v.height / REFERENCE.height);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, fit));
  const tallest = Math.max(HUD_CARD.height, HUD_CLUSTER.height);
  const px = (length: number) => Math.round(length * scale * 100) / 100;
  return {
    size: isSmallViewport(v) ? "small" : "normal",
    scale,
    top: px(INSET.top),
    side: px(INSET.side),
    bottom: px(INSET.bottom),
    band: Math.ceil(px(INSET.top + tallest + BAND_GAP)),
    compact: v.height <= COMPACT_MAX_HEIGHT,
  };
}

/** Space between the score cluster, or the order cards, and a toast shown during a match. */
export const TOAST_GAP = 8;
/**
 * A one-line toast in the compact layout (Toast.module.css `.compact`): the 30 px close button plus
 * its 1 px border above and below.
 */
export const TOAST_COMPACT_HEIGHT = 32;

/**
 * Where the toast of a match sits. In a window with room it hangs under the score cluster, its right
 * edge in line with it: out of the middle, where the crates and the serving window are. A compact
 * window (640×360) has no free band: the toast would cover the kitchen's back row and a name tag
 * there. It sits on the bottom edge instead, in the strip the controls hint uses (the HUD's own
 * bottom margin up), over the floor apron below the kitchen on the three levels, and clear of the
 * order cards and the timer.
 */
export function toastDock(v: Viewport): { edge: "top" | "bottom"; offset: number } {
  const l = hudLayoutFor(v);
  return l.compact
    ? { edge: "bottom", offset: l.bottom }
    : { edge: "top", offset: l.top + Math.ceil(l.scale * HUD_CLUSTER.height) + TOAST_GAP };
}

/** The narrowest compact toast worth showing in the HUD band (a one-line message, ellipsised). */
export const TOAST_BAND_MIN_WIDTH = 200;

/**
 * While the controls hint is on screen (the first 20 s of a match, about 550 px wide at 640×360,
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
  // The hundredth is for the division: at 16:9 five cards fit to the pixel.
  const free = v.width / l.scale - 2 * INSET.side - HUD_CLUSTER.width - QUEUE_GAP + 0.01;
  const width = (n: number, chip: number) => n * HUD_CARD.width + (n - 1) * CARD_GAP + chip;
  if (width(total, 0) <= free) return total;
  let n = total - 1;
  while (n > 1 && width(n, MORE_CHIP) > free) n -= 1;
  return Math.max(1, n);
}
