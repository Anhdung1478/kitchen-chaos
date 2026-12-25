import { describe, expect, it } from "vitest";
import { LEVEL_THEMES, type StationType } from "../keys";
import { layoutFromAscii } from "./ascii-layout";
import { LEVEL_FIXTURES } from "./fixtures";

const starter = (): ReturnType<typeof layoutFromAscii> => {
  const f = LEVEL_FIXTURES["starter-kitchen"];
  return layoutFromAscii("starter-kitchen", f.rows, f.crates);
};

function countByType(types: readonly StationType[]): Partial<Record<StationType, number>> {
  const out: Partial<Record<StationType, number>> = {};
  for (const t of types) out[t] = (out[t] ?? 0) + 1;
  return out;
}

describe("layoutFromAscii", () => {
  it("reads the Starter Kitchen: 14 x 10, the station counts of the grid, a bread crate at (2,1)", () => {
    const layout = starter();
    expect(layout.theme).toBe("starter-kitchen");
    expect(layout.width).toBe(14);
    expect(layout.height).toBe(10);
    expect(layout.tiles).toHaveLength(140);
    expect(layout.tiles[0]).toBe("wall");
    expect(countByType(layout.stations.map((s) => s.type))).toEqual({
      counter: 25,
      crate: 6,
      "serving-window": 2,
      stove: 2,
      board: 2,
      grill: 2,
      trash: 1,
      "plate-stack": 1,
      sink: 1,
      "dish-rack": 1,
      "dirty-return": 1,
    });
    const crate = layout.stations.find((s) => s.x === 2 && s.y === 1);
    expect(crate).toMatchObject({ type: "crate", ingredient: "bread" });
  });

  it("numbers stations from 1, row by row then column by column, counters included", () => {
    const layout = starter();
    expect(layout.stations.map((s) => s.id)).toEqual(layout.stations.map((_, i) => i + 1));
    expect(layout.stations[0]).toMatchObject({ id: 1, type: "counter", x: 1, y: 1 });
    expect(layout.stations[1]).toMatchObject({
      id: 2,
      type: "crate",
      x: 2,
      y: 1,
      ingredient: "bread",
    });
    const keys = layout.stations.map((s) => s.y * layout.width + s.x);
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
  });

  it("makes station, spawn and floor cells floor; walls wall; water and gangplank their own", () => {
    const layout = starter();
    const at = (x: number, y: number): string | undefined => layout.tiles[y * layout.width + x];
    expect(at(1, 1)).toBe("floor"); // counter
    expect(at(3, 3)).toBe("floor"); // spawn 1
    expect(at(4, 3)).toBe("floor");
    expect(at(13, 5)).toBe("wall");
    const f = LEVEL_FIXTURES["floating-restaurant"];
    const floating = layoutFromAscii("floating-restaurant", f.rows, f.crates);
    expect(floating.tiles[1 * floating.width + 8]).toBe("water");
    expect(floating.tiles[5 * floating.width + 8]).toBe("gangplank");
  });

  it("reads the road, the gate and the turning plank as tiles", () => {
    expect(layoutFromAscii("test-kitchen", ["H:.+~#"], {}).tiles).toEqual([
      "gate",
      "road",
      "floor",
      "plank",
      "water",
      "wall",
    ]);
  });

  it("maps every legend letter to its station type", () => {
    const layout = layoutFromAscii("test-kitchen", ["#CXBUFMSGKRPWDOTa#"], { a: "egg" });
    expect(layout.stations.map((s) => s.type)).toEqual([
      "counter",
      "counter",
      "board",
      "stove",
      "stove",
      "stove",
      "stove",
      "grill",
      "sink",
      "dish-rack",
      "plate-stack",
      "bowl-stack",
      "dirty-return",
      "serving-window",
      "trash",
      "crate",
    ]);
    expect(layout.stations.at(-1)?.ingredient).toBe("egg");
    expect(layout.stations.every((s) => s.facing === undefined)).toBe(true);
  });

  it("throws on an unknown symbol, a crate letter with no ingredient, and ragged rows", () => {
    expect(() => layoutFromAscii("test-kitchen", ["#?#"], {})).toThrow(/unknown symbol/);
    expect(() => layoutFromAscii("test-kitchen", ["#a#"], {})).toThrow(/unknown symbol/);
    expect(() => layoutFromAscii("test-kitchen", ["###", "##"], {})).toThrow(/ragged/);
    expect(() => layoutFromAscii("test-kitchen", [], {})).toThrow();
  });

  it("parses every fixture", () => {
    for (const id of LEVEL_THEMES) {
      const f = LEVEL_FIXTURES[id];
      const layout = layoutFromAscii(id, f.rows, f.crates);
      expect(layout.width * layout.height).toBe(layout.tiles.length);
      expect(layout.stations.length).toBeGreaterThan(0);
    }
  });
});
