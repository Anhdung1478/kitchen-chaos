import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { formatGalleryParams, GALLERY_PARAM_KEYS, parseGalleryParams } from "../params";
import { GALLERY_VIEWS } from "./index";

const presets = GALLERY_VIEWS.flatMap((view) => view.presets.map((p) => ({ view, preset: p })));

describe("GALLERY_VIEWS", () => {
  it("holds the grid first, with unique view names", () => {
    const names = GALLERY_VIEWS.map((view) => view.name);
    expect(names[0]).toBe("grid");
    expect(new Set(names).size).toBe(names.length);
  });

  it("has unique preset names that are safe file names", () => {
    const names = presets.map(({ preset: p }) => p.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z0-9-]+$/);
  });

  it("has presets with a size, their own view and an explicit time", () => {
    for (const { view, preset: p } of presets) {
      const q = new URLSearchParams(p.params);
      expect(q.has("t"), `${p.name} has no explicit t`).toBe(true);
      expect(q.get("view"), p.name).toBe(view.name);
      expect(parseGalleryParams(p.params).view).toBe(view.name);
      expect(p.width).toBeGreaterThan(0);
      expect(p.height).toBeGreaterThan(0);
    }
  });

  it("has presets whose every query key the parser knows", () => {
    for (const { preset: p } of presets) {
      for (const key of new URLSearchParams(p.params).keys()) {
        expect(GALLERY_PARAM_KEYS, `${p.name}: unknown key "${key}"`).toContain(key);
      }
    }
  });

  it("has presets that equal their own normalised form", () => {
    for (const { preset: p } of presets) {
      const normal = formatGalleryParams(parseGalleryParams(p.params), { always: ["view", "t"] });
      expect(p.params, p.name).toBe(normal);
    }
  });

  it("has grid presets, each showing something", () => {
    const grid = GALLERY_VIEWS.find((view) => view.name === "grid");
    expect(grid?.presets.map((p) => p.name)).toEqual([
      "ingredients-raw",
      "ingredients-chopped",
      "ingredients-cooked",
      "ingredients-burnt",
      "ingredients-real-scale",
      "ingredients-night-market",
      "ingredients-floating",
      "chefs",
      "cookware",
      "dishes",
      "filled-bread",
      "filled-bread-real-scale",
      "plated-bread",
      "dishes-real-scale",
      "stations-starter-kitchen",
      "stations-night-market",
      "stations-floating-restaurant",
      "stations-busy-street",
      "stations-sky-balloons",
      "stations-volcano-rim",
      "stations-test-kitchen",
    ]);
    for (const p of grid?.presets ?? []) {
      expect(catalog(parseGalleryParams(p.params)).length, p.name).toBeGreaterThan(0);
    }
  });
});
