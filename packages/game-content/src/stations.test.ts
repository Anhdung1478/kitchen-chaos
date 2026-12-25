import { describe, expect, it } from "vitest";
import { MAP_SYMBOLS, STATION_TYPES } from "./stations";

const SYMBOLS = [
  "#",
  ".",
  "~",
  "=",
  ":",
  "H",
  "+",
  "1",
  "2",
  "3",
  "4",
  "C",
  "X",
  "B",
  "U",
  "F",
  "M",
  "S",
  "G",
  "K",
  "R",
  "P",
  "W",
  "D",
  "O",
  "T",
];
const TYPES = [
  "counter",
  "crate",
  "board",
  "stove",
  "grill",
  "sink",
  "dish-rack",
  "plate-stack",
  "bowl-stack",
  "dirty-return",
  "serving-window",
  "trash",
];

describe("MAP_SYMBOLS", () => {
  it("has exactly the 26 symbols and no lowercase letter", () => {
    expect(Object.keys(MAP_SYMBOLS).sort()).toEqual([...SYMBOLS].sort());
    expect(Object.keys(MAP_SYMBOLS).some((k) => /^[a-z]$/.test(k))).toBe(false);
  });

  it.each([
    ["#", { kind: "tile", tile: "wall" }],
    [".", { kind: "tile", tile: "floor" }],
    ["~", { kind: "tile", tile: "water" }],
    ["=", { kind: "tile", tile: "gangplank" }],
    [":", { kind: "tile", tile: "road" }],
    ["H", { kind: "tile", tile: "gate" }],
    ["+", { kind: "tile", tile: "plank" }],
    ["1", { kind: "spawn", spawnIndex: 0 }],
    ["2", { kind: "spawn", spawnIndex: 1 }],
    ["3", { kind: "spawn", spawnIndex: 2 }],
    ["4", { kind: "spawn", spawnIndex: 3 }],
    ["C", { kind: "station", station: "counter" }],
    ["X", { kind: "station", station: "counter", extinguisher: true }],
    ["B", { kind: "station", station: "board" }],
    ["U", { kind: "station", station: "stove", cookware: "pot" }],
    ["F", { kind: "station", station: "stove", cookware: "pan" }],
    ["M", { kind: "station", station: "stove", cookware: "steamer" }],
    ["S", { kind: "station", station: "stove" }],
    ["G", { kind: "station", station: "grill" }],
    ["K", { kind: "station", station: "sink" }],
    ["R", { kind: "station", station: "dish-rack" }],
    ["P", { kind: "station", station: "plate-stack" }],
    ["W", { kind: "station", station: "bowl-stack" }],
    ["D", { kind: "station", station: "dirty-return" }],
    ["O", { kind: "station", station: "serving-window" }],
    ["T", { kind: "station", station: "trash" }],
  ])("symbol %s", (symbol, expected) => {
    expect(MAP_SYMBOLS[symbol]).toStrictEqual(expected);
  });

  it("S has no cookware key", () => {
    expect("cookware" in (MAP_SYMBOLS.S ?? {})).toBe(false);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(MAP_SYMBOLS)).toBe(true);
    expect(Object.isFrozen(MAP_SYMBOLS.X)).toBe(true);
  });
});

describe("STATION_TYPES", () => {
  it("has the 12 types with matching nameKeys", () => {
    expect(Object.keys(STATION_TYPES).sort()).toEqual([...TYPES].sort());
    for (const [type, def] of Object.entries(STATION_TYPES)) {
      expect(def.type).toBe(type);
      expect(def.nameKey).toBe(`station.${type}`);
    }
  });

  it("flammable types are counter board stove grill; holdsItem adds the crate and the stacks", () => {
    const flammable = Object.values(STATION_TYPES)
      .filter((d) => d.flammable)
      .map((d) => d.type);
    const holds = Object.values(STATION_TYPES)
      .filter((d) => d.holdsItem)
      .map((d) => d.type);
    expect(flammable.sort()).toEqual(["board", "counter", "grill", "stove"]);
    expect(holds.sort()).toEqual([
      "board",
      "bowl-stack",
      "counter",
      "crate",
      "grill",
      "plate-stack",
      "stove",
    ]);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(STATION_TYPES)).toBe(true);
    expect(Object.isFrozen(STATION_TYPES.counter)).toBe(true);
  });
});
