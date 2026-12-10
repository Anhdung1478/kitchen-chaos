import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { formatGalleryParams, parseGalleryParams } from "../params";
import { pickView } from "../pick-view";
import { GALLERY_VIEWS } from "./index";

const presets = GALLERY_VIEWS.flatMap((view) => view.presets.map((preset) => ({ view, preset })));

describe("GALLERY_VIEWS", () => {
  it("has unique view names, the grid first", () => {
    const names = GALLERY_VIEWS.map((view) => view.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names[0]).toBe("grid");
  });

  it("has unique preset names that are safe file names", () => {
    const names = presets.map(({ preset }) => preset.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z0-9-]+$/);
  });

  it("has presets that name their own view, parse and have a size", () => {
    for (const { view, preset } of presets) {
      const p = parseGalleryParams(preset.params);
      expect(p.view, preset.name).toBe(view.name);
      expect(preset.width).toBeGreaterThan(0);
      expect(preset.height).toBeGreaterThan(0);
      expect(parseGalleryParams(formatGalleryParams(p))).toEqual(p);
    }
  });

  it("has grid presets that freeze time at 0 and show something", () => {
    const grid = GALLERY_VIEWS.find((view) => view.name === "grid");
    expect(grid?.presets.map((preset) => preset.name)).toEqual([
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
      "dishes-real-scale",
      "stations-starter-kitchen",
      "stations-night-market",
      "stations-floating-restaurant",
      "stations-test-kitchen",
    ]);
    for (const preset of grid?.presets ?? []) {
      expect(preset.params, preset.name).toMatch(/[?&]t=0(&|$)/);
      expect(catalog(parseGalleryParams(preset.params)).length, preset.name).toBeGreaterThan(0);
    }
  });
});

describe("pickView", () => {
  it("falls back to the first view for an unknown name", () => {
    expect(pickView(GALLERY_VIEWS, "no-such-view")).toBe(GALLERY_VIEWS[0]);
    expect(pickView(GALLERY_VIEWS, "grid")).toBe(GALLERY_VIEWS[0]);
  });
});
