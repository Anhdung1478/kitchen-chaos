import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import { LEVEL_BALLOONS, LEVEL_STREET } from "../game/testing/levels";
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

  it("lists the car lanes and the turning planks in the level's order, and neither elsewhere", () => {
    const street = levelLayoutFrom(loadLevel(LEVEL_STREET, 2));
    expect(street.lanes).toEqual([
      { axis: "x", at: 6, direction: 1, vehicle: "van" },
      { axis: "x", at: 7, direction: -1, vehicle: "scooter" },
    ]);
    expect(street).not.toHaveProperty("planks");
    const sky = LEVEL_BALLOONS.environment.find((m) => m.id === "turning-planks");
    if (sky === undefined) throw new Error("no planks");
    const layout = levelLayoutFrom(loadLevel(LEVEL_BALLOONS, 2));
    expect(layout.planks).toEqual(sky.planks.map(({ pivot, length }) => ({ pivot, length })));
    expect(layout).not.toHaveProperty("lanes");
    const plain = levelLayoutFrom(loadLevel(getLevel("starter-kitchen"), 2));
    expect(plain).not.toHaveProperty("lanes");
    expect(plain).not.toHaveProperty("planks");
  });
});
