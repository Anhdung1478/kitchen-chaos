import { describe, expect, it } from "vitest";
import { CHEFS, MAP_SYMBOLS, SLOT_COLORS, STATION_TYPES, TUNING, getLevel } from "./index";

describe("@kc/game-content barrel", () => {
  it("exposes the public data and accessors", () => {
    expect(TUNING).toBeDefined();
    expect(MAP_SYMBOLS).toBeDefined();
    expect(STATION_TYPES).toBeDefined();
    expect(CHEFS.map((c) => c.id)).toEqual([
      "tomato",
      "basil",
      "blueberry",
      "mango",
      "taro",
      "peach",
    ]);
    expect(SLOT_COLORS).toHaveLength(4);
    expect(getLevel("starter-kitchen").id).toBe("starter-kitchen");
  });
});
