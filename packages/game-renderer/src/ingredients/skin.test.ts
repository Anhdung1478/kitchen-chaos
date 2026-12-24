import { describe, expect, it } from "vitest";
import { bakeParts, linearRgb } from "../geometry";
import type { Vec3 } from "../types";
import { ring, skin } from "./skin";

const [DARK, PALE] = [0x112233, 0xddeeff];
const ANGLES = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k * Math.PI) / 4);
const tube = (along: Vec3, up: Vec3): Vec3[][] =>
  [0, 1, 2].map((t) => ring([along[0] * t, along[1] * t, along[2] * t], along, up, 0.5, ANGLES));

describe("skin", () => {
  it.each([
    [
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [1, 0, 0],
    ],
  ] as const)("has its outside outside along %j", (along, up) => {
    const baked = bakeParts(skin(tube([...along], [...up]), () => DARK));
    const [position, normal] = [baked.getAttribute("position"), baked.getAttribute("normal")];
    expect(position.count).toBe(2 * 8 * 2 * 3);
    for (let i = 0; i < position.count; i += 1) {
      const p = [position.getX(i), position.getY(i), position.getZ(i)];
      const n = [normal.getX(i), normal.getY(i), normal.getZ(i)];
      const outward = p.reduce((sum, v, k) => sum + (along[k] === 1 ? 0 : v * (n[k] ?? 0)), 0);
      expect(outward).toBeGreaterThan(0.45);
    }
  });

  it("makes one part per colour, and the light runs on over the border between them", () => {
    const parts = skin(tube([1, 0, 0], [0, 1, 0]), (_row, column) => (column === 0 ? PALE : DARK));
    expect(parts.map((part) => part.color)).toEqual([PALE, DARK]);
    const whole = bakeParts(skin(tube([1, 0, 0], [0, 1, 0]), () => DARK));
    const pale = bakeParts(parts.slice(0, 1));
    const read = (g: typeof whole, i: number): number[] =>
      ["position", "normal"].flatMap((name) => {
        const a = g.getAttribute(name);
        return [a.getX(i), a.getY(i), a.getZ(i)];
      });
    expect(read(pale, 0)).toEqual(read(whole, 0));
    expect(pale.getAttribute("color").getX(0)).toBeCloseTo(linearRgb(PALE)[0], 5);
  });

  it("leaves out the flat facets of a ring that is one point, and refuses rings of different lengths", () => {
    const [first = []] = tube([1, 0, 0], [0, 1, 0]);
    const point = ring([1, 0, 0], [1, 0, 0], [0, 1, 0], 0, ANGLES);
    expect(bakeParts(skin([first, point], () => DARK)).getAttribute("position").count).toBe(8 * 3);
    expect(() => skin([first, point.slice(1)], () => DARK)).toThrow(/different lengths/);
  });
});
