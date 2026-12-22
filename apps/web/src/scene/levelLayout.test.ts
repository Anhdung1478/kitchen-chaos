import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import { levelLayoutFrom } from "./levelLayout";

describe("levelLayoutFrom", () => {
  it("copies the starter kitchen's grid and lists one station per instance, crates with their ingredient", () => {
    const level = loadLevel(getLevel("starter-kitchen"), 2);
    const layout = levelLayoutFrom(level);
    expect(layout.theme).toBe("starter-kitchen");
    expect(layout.width).toBe(level.width);
    expect(layout.height).toBe(level.height);
    expect(layout.tiles).toEqual(level.tiles);
    expect(layout.stations).toHaveLength(level.stations.length);
    for (const s of level.stations) {
      const out = layout.stations.find((o) => o.id === s.id);
      expect(out).toMatchObject({ id: s.id, type: s.type, x: s.x, y: s.y });
      if (s.type === "crate") expect(out?.ingredient).toBe(s.crateIngredient);
      else expect(out?.ingredient).toBeUndefined();
    }
    expect(layout.stations.some((s) => s.type === "crate")).toBe(true);
  });

  it("takes the look from the level's theme, never from its id", () => {
    const def = {
      ...getLevel("starter-kitchen"),
      id: "first-grill",
      theme: "night-market" as const,
    };
    expect(levelLayoutFrom(loadLevel(def, 2)).theme).toBe("night-market");
  });
});
