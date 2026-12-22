import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { listRecipes } from "@kc/game-content";
import {
  BADGE_GAP,
  BADGE_SIZE,
  CARD_BORDER,
  CARD_PADDING,
  componentRow,
  HUD_CARD,
  HUD_CLUSTER,
  hudLayoutFor,
  COMPACT_MAX_HEIGHT,
  isSmallViewport,
  toastCapFor,
  toastInBand,
  TOAST_BAND_MIN_WIDTH,
  toastDock,
  TOAST_COMPACT_HEIGHT,
  TOAST_STACK_GAP,
  TOAST_GAP,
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

  it("makes the band the top margin plus the tallest piece, scaled, plus a gap", () => {
    for (const vp of [
      { width: 640, height: 360 },
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
    ]) {
      const l = hudLayoutFor(vp);
      const tallest = Math.max(HUD_CARD.height, HUD_CLUSTER.height) * l.scale;
      expect(l.band).toBeGreaterThanOrEqual(l.top + tallest);
      expect(l.band).toBeLessThan(l.top + tallest + 6);
    }
  });

  it("keeps the cluster no taller than the cards, so the cards set the band", () => {
    expect(HUD_CLUSTER.height).toBeLessThanOrEqual(HUD_CARD.height);
  });

  it("the normal band is the theme's safe area", () => {
    const l = hudLayoutFor({ width: 1280, height: 720 });
    expect({ top: l.band, bottom: l.bottom, side: l.side }).toEqual(HUD_SAFE_AREA);
  });

  it.each([
    [640, 360, 0.62],
    [1280, 720, 0.75],
    [1920, 1080, 0.82],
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

  it("takes the HUD band at 640×360 from 94 px (26.1 %) to 85 px (23.6 %), and leaves 1280×720 as it was", () => {
    const small = hudLayoutFor({ width: 640, height: 360 });
    expect({ scale: small.scale, top: small.top, band: small.band }).toEqual({
      scale: 0.55,
      top: 6,
      band: 85,
    });
    expect(small.size).toBe("small");
    expect(small.band / 360).toBeLessThan(0.24);
    expect(hudLayoutFor({ width: 800, height: 450 }).band).toBe(94); // the 0.6 small layout, as before
    const normal = hudLayoutFor({ width: 1280, height: 720 });
    expect({ scale: normal.scale, top: normal.top, band: normal.band }).toEqual({
      scale: 1,
      top: 12,
      band: 152,
    });
  });
});

describe("toastCapFor and toastDock", () => {
  it("caps nothing where there is room, and shows one toast in every compact window", () => {
    expect(toastCapFor({ width: 1280, height: 720 })).toBe(Infinity);
    expect(toastCapFor({ width: 640, height: 360 })).toBe(1);
    for (const height of [200, 300, 360, 400]) expect(toastCapFor({ width: 640, height })).toBe(1);
  });

  it("hangs below the HUD band where there is room", () => {
    for (const vp of [
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
      { width: 800, height: 450 },
    ]) {
      expect(toastDock(vp)).toEqual({ edge: "top", offset: hudLayoutFor(vp).band + TOAST_GAP });
    }
  });

  it("docks on the bottom edge, in the controls hint strip, in every compact window (640×360: y 316–348)", () => {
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
    expect(top).toBe(316);
    expect(top).toBeGreaterThan(hudLayoutFor(vp).band + 200);
    expect(top + TOAST_COMPACT_HEIGHT + toastDock(vp).offset).toBe(vp.height);
  });

  it("goes into the HUD band beside the cards while the controls hint shows (640×360)", () => {
    const vp = { width: 640, height: 360 };
    // no card: from the side margin up to 8 px short of the cluster (x 461 at this size)
    expect(toastInBand(vp, 0)).toEqual({ top: 6, left: 12, right: 188 });
    // one card (ends at 104): left of it is the card, right of it the toast
    expect(toastInBand(vp, 104)).toEqual({ top: 6, left: 112, right: 188 });
    // the toast ends at x 452 (cluster at 461 less 8): 452 - 112 >= 200
    // three cards end near 298: not enough room, the toast keeps the bottom strip
    expect(toastInBand(vp, 298)).toBeNull();
    expect(TOAST_BAND_MIN_WIDTH).toBe(200);
    // the stretch is always clear of the cluster
    const band = toastInBand(vp, 104)!;
    expect(vp.width - band.right).toBeLessThan(vp.width - 12 - 0.55 * 304);
  });

  it("the compact toast height is what the stylesheet adds up to (padding, border, close button)", () => {
    const css = read("./Toast.module.css");
    const tokens = read("./tokens.css");
    // A spacing token counts in --kc-unit, which is 16 px inside the HUD (`.kc-px`).
    const px = (name: string) =>
      16 * Number(new RegExp(`${name}:\\s*calc\\(([\\d.]+) \\* var`).exec(tokens)?.[1]);
    const rule = /\.compact\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/padding:\s*0 var\(--kc-space-1\) 0 var\(--kc-space-3\)/);
    const close = Number(/\.compact \.close\s*\{[^}]*height:\s*(\d+)px/.exec(css)?.[1]);
    // The toast's own border, all round (the stripe widens the left side only); .compact keeps it.
    const border = Number(/\.toast\s*\{[^}]*?[^-]border:\s*(\d+)px/.exec(css)?.[1]);
    expect(rule).not.toMatch(/border/);
    // no vertical padding: the 28 px close button and the border make the height
    expect(TOAST_COMPACT_HEIGHT).toBe(close + 2 * border);
    // the gap between two toasts, and the one-line clamp that makes the height above true
    expect(css).toMatch(/\.host\s*\{[^}]*gap:\s*var\(--kc-space-2\)/);
    expect(TOAST_STACK_GAP).toBe(px("--kc-space-2"));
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
    const css = read("./OrderCard.module.css");
    const tooltip = /\.tooltip\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(tooltip).toContain(`width: ${HUD_CARD.width - 2 * CARD_BORDER}px;`);
    expect(tooltip.replace(/\s+/g, " ")).toContain(
      "left: calc( var(--cell-index, 0) * -1 * (var(--cell, 32px) + var(--cell-gap, var(--kc-space-2))) - var(--kc-space-1) );",
    );
    expect(tooltip).not.toMatch(/nowrap|max-content/);
  });

  it("badges are stacked above the next cell and under the tooltip", () => {
    const css = read("./OrderCard.module.css");
    const layer = (rule: RegExp) => Number(/z-index:\s*(\d+)/.exec(rule.exec(css)?.[0] ?? "")?.[1]);
    expect(layer(/\.state,\s*\.method\s*\{[^}]*\}/)).toBeGreaterThan(0);
    expect(layer(/\.tooltip\s*\{[^}]*\}/)).toBeGreaterThan(
      layer(/\.state,\s*\.method\s*\{[^}]*\}/),
    );
    // A stacking context on the cell would trap its badges and tooltip under the next cell.
    expect(/\.component(:hover)?\s*\{[^}]*z-index/.test(css)).toBe(false);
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
  it("shows five cards at 1280; a sixth and seventh cut to five with room for +N", () => {
    const vp = { width: 1280, height: 720 };
    expect(visibleOrderCount(5, vp)).toBe(5);
    expect(visibleOrderCount(6, vp)).toBe(5);
    expect(visibleOrderCount(8, vp)).toBe(5);
  });

  it("shows five cards at 640x360 and clips the newest of more", () => {
    const vp = { width: 640, height: 360 };
    expect(visibleOrderCount(3, vp)).toBe(3);
    expect(visibleOrderCount(5, vp)).toBe(5);
    expect(visibleOrderCount(6, vp)).toBe(4);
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
        const chip = n < total ? 52 : 0;
        const used = l.scale * (n * HUD_CARD.width + (n - 1) * 8 + chip);
        const free = width - 2 * l.side - l.scale * HUD_CLUSTER.width - 12;
        if (n > 1) expect(used).toBeLessThanOrEqual(free);
      }
    }
  });
});

describe("componentRow", () => {
  const MOST = Math.max(...listRecipes().map((r) => r.components.length));

  it("covers the largest recipe in the content (4 today)", () => {
    expect(MOST).toBe(4);
  });

  it("keeps the row, with the badge row under each cell, inside the card for 1 to the most components", () => {
    const inner = HUD_CARD.width - 2 * (CARD_PADDING + CARD_BORDER);
    for (let n = 1; n <= MOST; n++) {
      const { cell, gap } = componentRow(n);
      expect(cell).toBeGreaterThanOrEqual(20);
      expect(n * cell + (n - 1) * gap).toBeLessThanOrEqual(inner);
      // Two badges and the space between them are no wider than the cell they sit under.
      expect(2 * BADGE_SIZE + BADGE_GAP).toBeLessThanOrEqual(cell);
    }
  });

  it("uses the same numbers as the stylesheet and the tokens, so drift fails here", () => {
    const tokens = read("./tokens.css");
    // A spacing token counts in --kc-unit, which is 16 px inside the HUD (`.kc-px`).
    const px = (name: string) =>
      16 * Number(new RegExp(`${name}:\\s*calc\\(([\\d.]+) \\* var`).exec(tokens)?.[1]);
    const outline = Number(/--kc-outline:\s*(\d+)px/.exec(tokens)?.[1]);
    const css = read("./OrderCard.module.css");
    expect(CARD_PADDING).toBe(px("--kc-space-1"));
    expect(css).toMatch(/\.card\s*\{[^}]*padding:\s*var\(--kc-space-2\) var\(--kc-space-1\)/);
    // The row is computed for a border at least as wide as the one drawn.
    expect(outline).toBeGreaterThan(0);
    expect(CARD_BORDER).toBeGreaterThanOrEqual(outline);
    expect(css).toMatch(/\.card\s*\{[^}]*border:\s*var\(--kc-outline\)/);
    expect(css).toMatch(new RegExp(`\\.card\\s*\\{[^}]*width:\\s*${HUD_CARD.width}px`));
    const badge = /\.state,\s*\.method\s*\{[^}]*width:\s*(\d+)px/.exec(css);
    expect(BADGE_SIZE).toBe(Number(badge?.[1]));
    const row = /\.badges\s*\{[^}]*gap:\s*(\d+)px/.exec(css);
    expect(BADGE_GAP).toBe(Number(row?.[1]));
  });

  it("uses the roomy size while it fits and the card's CSS takes the sizes from the row", () => {
    expect(componentRow(4)).toEqual({ cell: 32, gap: 3 });
    expect(componentRow(5)).toEqual({ cell: 26, gap: 2 });
    const css = read("./OrderCard.module.css");
    expect(css).toContain("var(--cell");
    expect(css).toContain("var(--cell-gap");
  });
});
