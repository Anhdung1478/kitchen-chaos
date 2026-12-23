import { listLevels, listStages } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { LEVEL_KITCHEN } from "../testing/fixtures";
import { selectProfile } from "./select";

describe("selectProfile", () => {
  it.each([
    [1, 3],
    [2, 3],
    [3, 4],
    [4, 5],
  ] as const)("%i players gives maxActiveOrders %i", (players, expected) => {
    expect(selectProfile(LEVEL_KITCHEN, players).maxActiveOrders).toBe(expected);
  });

  it("returns the very object stored in the level, not a copy", () => {
    expect(selectProfile(LEVEL_KITCHEN, 1)).toBe(LEVEL_KITCHEN.profiles["1"]);
    expect(selectProfile(LEVEL_KITCHEN, 2)).toBe(LEVEL_KITCHEN.profiles["2"]);
    expect(selectProfile(LEVEL_KITCHEN, 3)).toBe(LEVEL_KITCHEN.profiles["3"]);
    expect(selectProfile(LEVEL_KITCHEN, 4)).toBe(LEVEL_KITCHEN.profiles["4"]);
  });
});

describe("selectProfile on every real level", () => {
  const levels = listLevels().filter((level) => !level.testOnly);

  it("covers every stage of the campaign", () => {
    expect(levels.map((level) => level.id)).toEqual(listStages());
  });

  describe.each(levels.map((level) => [level.id, level] as const))("%s", (_id, level) => {
    it("defines exactly the profiles for 1, 2, 3 and 4 players", () => {
      expect(Object.keys(level.profiles).sort()).toEqual(["1", "2", "3", "4"]);
    });

    it.each(PLAYER_COUNTS)("selects the level's own profile for %i players", (players) => {
      const profile = selectProfile(level, players);
      expect(profile).toBe(level.profiles[`${players}`]);
      expect(Object.values(level.profiles)).toContain(profile);
      expect(profile.maxActiveOrders).toBeGreaterThan(0);
    });

    it("never lowers maxActiveOrders as players are added", () => {
      const limits = PLAYER_COUNTS.map((n) => selectProfile(level, n).maxActiveOrders);
      for (let i = 1; i < limits.length; i++) {
        expect(limits[i]).toBeGreaterThanOrEqual(limits[i - 1] ?? 0);
      }
    });
  });
});
