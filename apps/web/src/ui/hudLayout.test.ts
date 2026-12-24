import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { listRecipes } from "@kc/game-content";
import {
  CARD_BORDER,
  CARD_GAP,
  CARD_PADDING,
  CARD_TOP,
  componentRow,
  HUD_CARD,
  HUD_CLUSTER,
  hudLayoutFor,
  COMPACT_MAX_HEIGHT,
  isSmallViewport,
  MORE_CHIP,
  QUEUE_GAP,
  toastInBand,
  TOAST_BAND_MIN_WIDTH,
  toastDock,
  TOAST_COMPACT_HEIGHT,
  TOAST_GAP,
  ticketRow,
  usableShare,
  visibleOrderCount,
} from "./hudLayout";
import { HUD_SAFE_AREA } from "./theme";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("hudLayoutFor", () => {
  it("picks the small layout at 900 px wide or 480 px tall, and the normal one above", () => {
    expect(isSmallViewport({ width: 900, height: 900 })).toBe(true);
    expect(isSmallViewport({ width: 1600, height: 480 })).toBe(true);
    expect(isSmallViewport({ width: 901, height: 481 })).toBe(false);
    expect(hudLayoutFor({ width: 640, height: 360 }).size).toBe("small");
    expect(hudLayoutFor({ width: 1280, height: 720 }).size).toBe("normal");
  });

  it("follows the window without steps, from 0.55 to 1.5 times the size at 1280x720", () => {
    const scale = (width: number, height: number) => hudLayoutFor({ width, height }).scale;
    expect(scale(1280, 720)).toBe(1);
    expect(scale(1024, 576)).toBeCloseTo(0.8, 6);
    expect(scale(1366, 768)).toBeCloseTo(1.067, 3);
    expect(scale(1920, 1080)).toBe(1.5);
    expect(scale(2560, 1080)).toBe(1.5);
    expect(scale(3840, 2160)).toBe(1.5);
    expect(scale(1600, 720)).toBe(1); // the tighter side decides
    expect(scale(640, 360)).toBe(0.55);
  });

  it("makes the band the top margin plus the tallest piece, scaled, plus a gap", () => {
    for (const vp of [
      { width: 640, height: 360 },
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]) {
      const l = hudLayoutFor(vp);
      const tallest = Math.max(HUD_CARD.height, HUD_CLUSTER.height) * l.scale;
      expect(l.band).toBeGreaterThanOrEqual(l.top + tallest);
      expect(l.band).toBeLessThan(l.top + tallest + 6 * Math.max(1, l.scale));
    }
  });

  it("keeps the cluster no taller than the cards, so the cards set the band", () => {
    expect(HUD_CLUSTER.height).toBeLessThanOrEqual(HUD_CARD.height);
  });

  it("the band at 1280x720 is the theme's safe area", () => {
    const l = hudLayoutFor({ width: 1280, height: 720 });
    expect({ top: l.band, bottom: l.bottom, side: l.side }).toEqual(HUD_SAFE_AREA);
  });

  it.each([
    [640, 360, 0.74],
    [1024, 576, 0.77],
    [1280, 720, 0.77],
    [1920, 1080, 0.77],
  ])("leaves %i×%i at least %d of the height for the kitchen", (width, height, min) => {
    expect(usableShare({ width, height })).toBeGreaterThanOrEqual(min);
  });
});

describe("the compact layout (windows up to 400 px tall)", () => {
  it("applies at 640×360 and not at 1280×720, 800×450 or 900×401", () => {
    expect(COMPACT_MAX_HEIGHT).toBe(400);
    expect(hudLayoutFor({ width: 640, height: 360 }).compact).toBe(true);
    expect(hudLayoutFor({ width: 1280, height: 720 }).compact).toBe(false);
    expect(hudLayoutFor({ width: 800, height: 450 }).compact).toBe(false);
    expect(hudLayoutFor({ width: 900, height: 401 }).compact).toBe(false);
  });

  it("keeps the HUD band under a quarter of the height in every window from 640×360", () => {
    const small = hudLayoutFor({ width: 640, height: 360 });
    expect(small.top).toBe(6.6);
    expect(small.band).toBe(77);
    expect(small.size).toBe("small");
    expect(small.band / 360).toBeLessThan(0.24);
    expect(hudLayoutFor({ width: 800, height: 450 }).band).toBe(88);
    expect(hudLayoutFor({ width: 1024, height: 576 }).band).toBe(112);
    expect(hudLayoutFor({ width: 1920, height: 1080 }).band).toBe(210);
    const normal = hudLayoutFor({ width: 1280, height: 720 });
    expect({ scale: normal.scale, top: normal.top, band: normal.band }).toEqual({
      scale: 1,
      top: 12,
      band: 140,
    });
  });
});

describe("toastDock", () => {
  it("hangs 8 px under the score cluster where there is room", () => {
    for (const [width, height, offset] of [
      [1280, 720, 144],
      [1920, 1080, 212],
      [800, 450, 93.5],
    ] as const) {
      const dock = toastDock({ width, height });
      expect(dock).toEqual({ edge: "top", offset });
      const { top, scale } = hudLayoutFor({ width, height });
      expect(offset - TOAST_GAP).toBeGreaterThanOrEqual(top + scale * HUD_CLUSTER.height);
    }
  });

  it("docks on the bottom edge, in the controls hint strip, in every compact window (640×360: y 315–347)", () => {
    for (const vp of [
      { width: 640, height: 360 },
      { width: 640, height: 300 },
      { width: 1280, height: 400 },
    ]) {
      expect(toastDock(vp)).toEqual({ edge: "bottom", offset: hudLayoutFor(vp).bottom });
    }
    const vp = { width: 640, height: 360 };
    const top = vp.height - toastDock(vp).offset - TOAST_COMPACT_HEIGHT;
    // below the cards and the timer (the band) and below the kitchen's back and middle rows
    expect(top).toBeCloseTo(314.8);
    expect(top).toBeGreaterThan(hudLayoutFor(vp).band + 200);
    expect(top + TOAST_COMPACT_HEIGHT + toastDock(vp).offset).toBe(vp.height);
  });

  it("goes into the HUD band beside the cards while the controls hint shows (640×360)", () => {
    const vp = { width: 640, height: 360 };
    const { top, side } = hudLayoutFor(vp);
    // no card: from the side margin up to 8 px short of the cluster (x 530 at this size)
    expect(toastInBand(vp, 0)).toEqual({ top, left: side, right: 118 });
    // one card (ends at 126): left of it is the card, right of it the toast
    expect(toastInBand(vp, 126)).toEqual({ top, left: 134, right: 118 });
    // the toast ends at x 522 (cluster at 530 less 8): 522 - 134 >= 200
    // three cards end near 357: not enough room, the toast keeps the bottom strip
    expect(toastInBand(vp, 357)).toBeNull();
    expect(TOAST_BAND_MIN_WIDTH).toBe(200);
    // the stretch is always clear of the cluster
    const band = toastInBand(vp, 126)!;
    expect(vp.width - band.right).toBeLessThan(vp.width - side - 0.55 * HUD_CLUSTER.width);
  });

  it("the compact toast height is what the stylesheet adds up to (padding, border, close button)", () => {
    const css = read("./Toast.module.css");
    const rule = /\.compact\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/padding:\s*0 var\(--kc-space-1\) 0 var\(--kc-space-3\)/);
    const close = Number(/\.compact \.close\s*\{[^}]*height:\s*(\d+)px/.exec(css)?.[1]);
    // The toast's own border, all round (the stripe widens the left side only); .compact keeps it.
    const border = Number(/\.toast\s*\{[^}]*?[^-]border:\s*(\d+)px/.exec(css)?.[1]);
    expect(rule).not.toMatch(/border/);
    // no vertical padding: the 28 px close button and the border make the height
    expect(TOAST_COMPACT_HEIGHT).toBe(close + 2 * border);
    // the one-line clamp that makes the height above true
    const text = /\.compact\s+\.text\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(text).toMatch(/white-space:\s*nowrap/);
    expect(text).toMatch(/overflow:\s*hidden/);
    expect(text).toMatch(/text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.toast\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});

describe("the CSS and the layout agree", () => {
  it("the order card's own size is the one the band is computed from", () => {
    const css = read("./OrderCard.module.css");
    const card = /\.card\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(card).toContain(`width: ${HUD_CARD.width}px;`);
    expect(card).toContain(`height: ${HUD_CARD.height}px;`);
  });

  it("an ingredient tooltip spans the card inside its border, from its own cell's place in the row", () => {
    const css = read("./ComponentCells.module.css");
    const tooltip = /\.tooltip\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(tooltip).toContain(`width: ${HUD_CARD.width - 2 * CARD_BORDER}px;`);
    expect(tooltip.replace(/\s+/g, " ")).toContain(
      `left: calc(var(--cell-index, 0) * -1 * (var(--cell) + var(--cell-gap)) - ${CARD_PADDING}px - 1px);`,
    );
    expect(tooltip).not.toMatch(/nowrap|max-content/);
  });

  it("the tooltip lies over the next cells: no cell is a stacking context", () => {
    const css = read("./ComponentCells.module.css");
    const tooltip = /\.tooltip\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(Number(/z-index:\s*(\d+)/.exec(tooltip)?.[1])).toBeGreaterThan(0);
    expect(css).toMatch(/\.cell\s*\{/);
    expect(/\.cell(:hover)?\s*\{[^}]*z-index/.test(css)).toBe(false);
  });

  it("the HUD takes its sizes from the layout variables, not from a media query", () => {
    const css = read("../screens/hud/Hud.module.css");
    expect(css).not.toMatch(/@media\s*\(max-(width|height)/);
    for (const v of ["--hud-scale", "--hud-top", "--hud-side", "--hud-bottom", "--hud-cluster-h"]) {
      expect(css).toContain(`var(${v})`);
    }
  });
});

describe("visibleOrderCount", () => {
  it.each([
    [1024, 576],
    [1093, 614],
    [1280, 720],
    [1366, 768],
    [1536, 864],
    [1920, 1080],
    [2560, 1080],
  ])("shows five cards, the most a stage has at once, at %ix%i", (width, height) => {
    expect(visibleOrderCount(5, { width, height })).toBe(5);
  });

  it("fills 1280 px to the pixel with five cards and the cluster", () => {
    const { side } = hudLayoutFor({ width: 1280, height: 720 });
    const cards = 5 * HUD_CARD.width + 4 * CARD_GAP;
    expect(2 * side + cards + QUEUE_GAP + HUD_CLUSTER.width).toBe(1280);
  });

  it("cuts the newest where they do not fit, with room for +N", () => {
    expect(visibleOrderCount(6, { width: 1280, height: 720 })).toBe(4);
    const vp = { width: 640, height: 360 };
    expect(visibleOrderCount(3, vp)).toBe(3);
    expect(visibleOrderCount(5, vp)).toBe(4);
    expect(visibleOrderCount(0, vp)).toBe(0);
  });

  it("always shows at least one card", () => {
    expect(visibleOrderCount(4, { width: 200, height: 200 })).toBe(1);
  });

  it("the cards never reach the cluster", () => {
    for (const width of [640, 800, 1280, 1920]) {
      const vp = { width, height: width > 900 ? 720 : 360 };
      const l = hudLayoutFor(vp);
      for (const total of [1, 3, 5, 8]) {
        const n = visibleOrderCount(total, vp);
        const chip = n < total ? MORE_CHIP : 0;
        const used = l.scale * (n * HUD_CARD.width + (n - 1) * CARD_GAP + chip);
        const free = width - 2 * l.side - l.scale * (HUD_CLUSTER.width + QUEUE_GAP);
        if (n > 1) expect(used).toBeLessThanOrEqual(free + 0.01);
      }
    }
  });
});

/** The arrow between two step glyphs and the space on each side of it (OrderCard.module.css). */
const STEP_ARROW = 5;
const STEP_GAP = 2;

describe("componentRow", () => {
  const MOST = Math.max(...listRecipes().map((r) => r.components.length));

  it("covers the largest recipe in the content (4 today)", () => {
    expect(MOST).toBe(4);
  });

  it("keeps the row inside the card, and two step glyphs inside a cell", () => {
    const inner = HUD_CARD.width - 2 * (CARD_PADDING + CARD_BORDER);
    for (let n = 1; n <= MOST; n++) {
      const { cell, gap, glyph } = componentRow(n);
      expect(n * cell + (n - 1) * gap).toBeLessThanOrEqual(inner);
      // chop, arrow, cook, inside the cell's 1 px border: the longest way to prepare anything
      expect(2 * glyph + STEP_ARROW + 2 * STEP_GAP).toBeLessThanOrEqual(cell - 2);
    }
  });

  it("uses the same numbers as the stylesheet, so drift fails here", () => {
    const card = /\.card\s*\{[^}]*\}/.exec(read("./OrderCard.module.css"))?.[0] ?? "";
    const css = read("./ComponentCells.module.css");
    expect(card).toContain(`padding: ${CARD_TOP}px ${CARD_PADDING}px 0;`);
    expect(card).toContain(`border: ${CARD_BORDER}px solid`);
    expect(css).toMatch(new RegExp(`\\.steps\\s*\\{[^}]*gap: calc\\(${STEP_GAP} / 16`));
    expect(css).toMatch(new RegExp(`\\.arrow\\s*\\{[^}]*width: calc\\(${STEP_ARROW} / 16`));
  });

  it("draws the raw thing at 54 px for two or three components and at 42 px for four", () => {
    expect(componentRow(2)).toEqual({ cell: 56, gap: 8, glyph: 18 });
    expect(componentRow(3)).toEqual({ cell: 56, gap: 8, glyph: 18 });
    expect(componentRow(4)).toEqual({ cell: 44, gap: 3, glyph: 16 });
    expect(componentRow(5)).toEqual({ cell: 35, gap: 3, glyph: 16 });
    const css = read("./ComponentCells.module.css");
    for (const v of ["--cell", "--cell-gap", "--glyph"]) expect(css).toContain(`var(${v})`);
  });
});

describe("ticketRow", () => {
  const MOST = Math.max(...listRecipes().map((r) => r.components.length));

  it("keeps the order ticket's row inside the card, and two step glyphs inside a cell", () => {
    const inner = HUD_CARD.width - 2 * (CARD_PADDING + CARD_BORDER);
    for (let n = 1; n <= MOST; n++) {
      const { cell, gap, glyph } = ticketRow(n);
      expect(n * cell + (n - 1) * gap).toBeLessThanOrEqual(inner);
      // chop, arrow, cook, with 3 px between, inside the cell's 1 px border
      expect(2 * glyph + STEP_ARROW + 2 * 3).toBeLessThanOrEqual(cell - 2);
    }
  });

  it("has wide cells for a dish of up to three parts and narrower ones for four", () => {
    expect(ticketRow(2)).toEqual({ cell: 60, gap: 4, glyph: 15 });
    expect(ticketRow(3)).toEqual({ cell: 59.5, gap: 4, glyph: 15 });
    expect(ticketRow(4)).toEqual({ cell: 43.75, gap: 4, glyph: 15 });
  });
});
