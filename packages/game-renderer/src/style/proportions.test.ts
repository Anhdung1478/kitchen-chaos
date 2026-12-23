import { describe, expect, it } from "vitest";
import { BUDGETS, PIECE_LAYOUTS } from "./proportions.js";

describe("BUDGETS", () => {
  it("has exactly the planned keys", () => {
    expect(Object.keys(BUDGETS).sort()).toEqual(
      [
        "ingredient",
        "filled-bread",
        "plated-bread",
        "cookware",
        "container",
        "item",
        "dish",
        "station",
        "tile",
        "chef",
        "env",
        "walker",
        "vehicle",
        "hazard",
        "prop",
        "gangplank",
        "levelStatic",
        "effects",
        "frame",
      ].sort(),
    );
  });
});

describe("PIECE_LAYOUTS", () => {
  it("is centred", () => {
    for (const layout of [PIECE_LAYOUTS.fan4, PIECE_LAYOUTS.fan5, PIECE_LAYOUTS.fan6]) {
      expect(layout.reduce((s, p) => s + p[0], 0)).toBeCloseTo(0, 3);
      expect(layout.reduce((s, p) => s + p[1], 0)).toBeCloseTo(0, 3);
    }
  });

  it("pins generated slots", () => {
    const L = PIECE_LAYOUTS;
    expect(L.scatter14[0]).toEqual([0.016, 0.0066, 351.6867]);
    expect(L.scatter14[13]).toEqual([-0.0853, 0.0432, 7.2634]);
    expect(L.fan4[0]).toEqual([-0.0849, -0.0155, -45]);
    expect(L.fan4[3]).toEqual([0.0849, -0.0155, 45]);
    expect(L.fan5[0]).toEqual([-0.1212, -0.0345, -60]);
    expect(L.fan5[4]).toEqual([0.1212, -0.0345, 60]);
    expect(L.fan6[0]).toEqual([-0.141, -0.0515, -70]);
    expect(L.fan6[5]).toEqual([0.141, -0.0515, 70]);
    expect(L.pile6[0]).toEqual([0, 0.11, 0, 0]);
    expect(L.pile6[5]).toEqual([0, 0, 65, 0.06]);
  });
});
