import { describe, expect, it } from "vitest";
import { LEVEL_KITCHEN } from "../testing/fixtures";
import { selectProfile } from "./select";

describe("selectProfile", () => {
  it.each([
    [2, 3],
    [3, 4],
    [4, 5],
  ] as const)("%i players gives maxActiveOrders %i", (players, expected) => {
    expect(selectProfile(LEVEL_KITCHEN, players).maxActiveOrders).toBe(expected);
  });

  it("returns the very object stored in the level, not a copy", () => {
    expect(selectProfile(LEVEL_KITCHEN, 2)).toBe(LEVEL_KITCHEN.profiles["2"]);
    expect(selectProfile(LEVEL_KITCHEN, 3)).toBe(LEVEL_KITCHEN.profiles["3"]);
    expect(selectProfile(LEVEL_KITCHEN, 4)).toBe(LEVEL_KITCHEN.profiles["4"]);
  });
});
