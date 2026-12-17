import { describe, expect, it } from "vitest";
import { layoutFromAscii } from "../ascii-layout";
import { LEVEL_FIXTURES } from "../fixtures";
import { LIGHTS, bulbPositions, catenary, pointsAlong, strandLines } from "./string-lights";

describe("catenary", () => {
  const a = [0, 2.8, 0] as const;
  const b = [8, 2.8, 2] as const;

  it("starts at a, ends at b and returns segments + 1 points", () => {
    const points = catenary(a, b, 0.35, 12);
    expect(points).toHaveLength(13);
    expect(points[0]).toEqual(a);
    expect(points[12]).toEqual(b);
  });

  it("lowers the midpoint by the sag", () => {
    const points = catenary(a, b, 0.35, 12);
    const mid = points[6];
    expect(mid?.[0]).toBeCloseTo(4, 6);
    expect(mid?.[2]).toBeCloseTo(1, 6);
    expect(mid?.[1]).toBeCloseTo(2.8 - 0.35, 3);
  });

  it("sags below a sloped chord by the sag at the middle", () => {
    const points = catenary([0, 3, 0], [4, 2, 0], 0.4, 8);
    expect(points[4]?.[1]).toBeCloseTo(2.5 - 0.4, 3);
  });
});

describe("pointsAlong", () => {
  it("places points every spacing of arc length, starting at the first", () => {
    const line = [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
    ] as const;
    const points = pointsAlong(line, 0.5);
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual([0, 0, 0]);
    expect(points[3]?.[0]).toBeCloseTo(1);
    expect(points[3]?.[2]).toBeCloseTo(0.5);
  });
});

// The footprint comes from the renderer's level fixtures; the "level fixtures" tests in audit/content-consistency.test.ts
// keep them equal to the content package's grid.
const fixture = LEVEL_FIXTURES["night-market"];
const layout = layoutFromAscii("night-market", fixture.rows, fixture.crates);

/** Arc length of a polyline, computed here independently of the builder. */
function arcLength(line: readonly (readonly [number, number, number])[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1];
    const b = line[i];
    if (a && b) total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/** Bulbs a strand carries: one at the start, then one every spacing along it. */
const expectedBulbs = (length: number): number =>
  Math.floor(length / LIGHTS.bulbSpacing + 1e-9) + 1;

describe("strand layout", () => {
  const strands = strandLines(layout);

  it("has four strands: two back spans and two side strands", () => {
    expect(strands).toHaveLength(4);
    const [back1, back2, left, right] = strands;
    expect(back1?.every((p) => p[2] === LIGHTS.backZ)).toBe(true);
    expect(back2?.every((p) => p[2] === LIGHTS.backZ)).toBe(true);
    expect(left?.every((p) => p[0] === -LIGHTS.outset)).toBe(true);
    expect(right?.every((p) => p[0] === layout.width + LIGHTS.outset)).toBe(true);
  });

  it("keeps every strand and bulb outside the play area's footprint", () => {
    // The strands stand at z = -0.5 and x = -0.6 / width + 0.6; 0.4 keeps a margin below the nearest, 0.5.
    const margin = 0.4;
    const outside = ([x, , z]: readonly [number, number, number]): boolean =>
      x < -margin || x > layout.width + margin || z < -margin || z > layout.height + margin;
    for (const line of strands) expect(line.every(outside)).toBe(true);
    expect(bulbPositions(layout).every(outside)).toBe(true);
  });

  it("puts bulbs along each strand at the bulb spacing, and sums them", () => {
    const counts = strands.map((line) => pointsAlong(line, LIGHTS.bulbSpacing).length);
    expect(counts).toEqual(strands.map((line) => expectedBulbs(arcLength(line))));
    expect(bulbPositions(layout)).toHaveLength(counts.reduce((a, b) => a + b, 0));
  });
});
