import { describe, expect, it } from "vitest";
import {
  CHAPTERS,
  CHEFS,
  MAP_SYMBOLS,
  SLOT_COLORS,
  STATION_TYPES,
  TUNING,
  UPCOMING_CHAPTERS,
  UPCOMING_LEVELS,
  getLevel,
  hasLevel,
} from "./index";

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

  it("keeps the upcoming chapters and levels out of the campaign", () => {
    for (const { id } of UPCOMING_CHAPTERS) expect(CHAPTERS.map((c) => c.id)).not.toContain(id);
    for (const { id } of UPCOMING_LEVELS) expect(hasLevel(id), id).toBe(false);
  });
});
