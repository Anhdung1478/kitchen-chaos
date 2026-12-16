import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HUD_CARD,
  HUD_CLUSTER,
  hudLayoutFor,
  isSmallViewport,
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

describe("the CSS and the layout agree", () => {
  it("the order card's own size is the one the band is computed from", () => {
    const css = read("./OrderCard.module.css");
    const card = /\.card\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(card).toContain(`width: ${HUD_CARD.width}px;`);
    expect(card).toContain(`height: ${HUD_CARD.height}px;`);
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
  it("shows five cards at 1280; a sixth cuts to four and leaves room for +N", () => {
    const vp = { width: 1280, height: 720 };
    expect(visibleOrderCount(5, vp)).toBe(5);
    expect(visibleOrderCount(6, vp)).toBe(4);
  });

  it("keeps the oldest cards and clips the newest at 640 px", () => {
    const vp = { width: 640, height: 360 };
    expect(visibleOrderCount(3, vp)).toBe(3);
    expect(visibleOrderCount(5, vp)).toBeLessThan(5);
    expect(visibleOrderCount(5, vp)).toBeGreaterThanOrEqual(3);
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
