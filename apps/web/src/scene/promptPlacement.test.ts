import { describe, expect, it } from "vitest";
import { placePrompt, type PlaceInput } from "./promptPlacement";

const base: PlaceInput = {
  x: 400,
  y: 300,
  w: 120,
  h: 28,
  clearance: 30,
  avoid: null,
  top: 150,
  bottom: 700,
  width: 800,
};

describe("placePrompt", () => {
  it("sits above the target, clear of its ring (the ring's radius plus a gap)", () => {
    expect(placePrompt(base)).toEqual({ x: 400, y: 270 });
  });

  it("goes below the target when the chef stands where the prompt would be", () => {
    const chef = { left: 370, right: 430, top: 200, bottom: 290 };
    expect(placePrompt({ ...base, avoid: chef })).toEqual({ x: 400, y: 358 });
  });

  it("goes below when above would enter the HUD band", () => {
    expect(placePrompt({ ...base, y: 170 }).y).toBe(170 + 30 + 28);
  });

  it("stays above when below would leave the canvas", () => {
    expect(placePrompt({ ...base, y: 690 }).y).toBe(660);
  });

  it("prefers a spot that fits over one that avoids the chef when only one fits", () => {
    const chef = { left: 370, right: 430, top: 200, bottom: 290 };
    // below does not fit (bottom 700), above overlaps the chef: above still wins over leaving the canvas
    expect(placePrompt({ ...base, y: 690, avoid: { ...chef, top: 600, bottom: 680 } }).y).toBe(660);
  });

  it("keeps the whole prompt inside the window sideways", () => {
    expect(placePrompt({ ...base, x: 10 }).x).toBe(64);
    expect(placePrompt({ ...base, x: 795 }).x).toBe(736);
  });
});
