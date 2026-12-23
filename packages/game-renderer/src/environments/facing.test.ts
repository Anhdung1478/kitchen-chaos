import { describe, expect, it } from "vitest";
import { layoutFromAscii } from "./ascii-layout";
import { facingYaw, gateYaw, inferFacing, laneAt, walkerGates, yawOfAngle } from "./facing";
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

describe("inferFacing on the new tiles", () => {
  it("faces a road and a plank, which are walked on, and not a gate", () => {
    const road = layoutFromAscii("busy-street", ["#C:#", "####"], {});
    expect(inferFacing(road, 1, 0)).toBe(1);
    const plank = layoutFromAscii("sky-balloons", ["~+C~", "~~~~"], {});
    expect(inferFacing(plank, 2, 0)).toBe(3);
    const gate = layoutFromAscii("busy-street", ["HC#", "###"], {});
    expect(inferFacing(gate, 1, 0)).toBe(0);
  });
});

describe("lanes and gates", () => {
  const layout = layoutFromAscii(
    "busy-street",
    ["#H#", "H:H", "#H#"],
    {},
    {
      lanes: [{ axis: "x", at: 1, direction: 1, vehicle: "van" }],
    },
  );

  it("turns a pose's angle into the yaw of a model that faces +z", () => {
    expect(yawOfAngle(0)).toBeCloseTo(Math.PI / 2, 9);
    expect(yawOfAngle(Math.PI / 2)).toBeCloseTo(0, 9);
  });

  it("turns a gate inwards on each border", () => {
    expect(gateYaw(layout, 1, 0)).toBe(0);
    expect(gateYaw(layout, 1, 2)).toBe(Math.PI);
    expect(gateYaw(layout, 0, 1)).toBe(Math.PI / 2);
    expect(gateYaw(layout, 2, 1)).toBe(-Math.PI / 2);
  });

  it("tells the ends of a lane from the gates of walkers", () => {
    expect(laneAt(layout, 0, 1)?.vehicle).toBe("van");
    expect(laneAt(layout, 1, 0)).toBeUndefined();
    expect(walkerGates(layout)).toEqual([
      [1, 0],
      [1, 2],
    ]);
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
