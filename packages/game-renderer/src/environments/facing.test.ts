import { describe, expect, it } from "vitest";
import { layoutFromAscii } from "./ascii-layout";
import { facingYaw, inferFacing } from "./facing";
import { LEVEL_FIXTURES } from "./fixtures";

const f = LEVEL_FIXTURES["starter-kitchen"];
const starter = layoutFromAscii("starter-kitchen", f.rows, f.crates);

describe("inferFacing", () => {
  it("faces the first walkable neighbour: south, east, west, north", () => {
    expect(inferFacing(starter, 6, 1)).toBe(0); // serving window
    expect(inferFacing(starter, 1, 4)).toBe(1); // board
    expect(inferFacing(starter, 12, 3)).toBe(3); // stove
    expect(inferFacing(starter, 2, 8)).toBe(2); // plate stack
  });

  it("returns 0 with no walkable neighbour (a corner counter)", () => {
    expect(inferFacing(starter, 1, 1)).toBe(0);
    expect(inferFacing(starter, 1, 8)).toBe(0);
  });

  it("counts the gangplank as walkable and water as not", () => {
    const layout = layoutFromAscii("floating-restaurant", ["#~C=#", "#~~~#"], {});
    expect(inferFacing(layout, 2, 0)).toBe(1);
    const wet = layoutFromAscii("floating-restaurant", ["~C~", "~~~"], {});
    expect(inferFacing(wet, 1, 0)).toBe(0);
  });
});

describe("facingYaw", () => {
  it("maps 0, 1, 2, 3 to 0, pi/2, pi, 3pi/2", () => {
    expect([0, 1, 2, 3].map((f) => facingYaw(f as 0 | 1 | 2 | 3))).toEqual([
      0,
      Math.PI / 2,
      Math.PI,
      (3 * Math.PI) / 2,
    ]);
  });
});
