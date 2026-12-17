import { describe, expect, it } from "vitest";
import { catenary, pointsAlong } from "./string-lights";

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
