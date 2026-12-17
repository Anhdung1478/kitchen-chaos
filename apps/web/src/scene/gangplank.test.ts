import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import { gangplankLook } from "./gangplank";

// floating-restaurant: extended 600 ticks, retracted 480.
const level = loadLevel(getLevel("floating-restaurant"), 2);
const look = gangplankLook(level);
const extended = { id: "gangplank", phase: 0, since: 181 };

describe("gangplankLook", () => {
  it("is extended without a warning until 90 ticks before the retract at 781", () => {
    expect(look(extended, 600)).toEqual({ extension: 1, warning: false });
    expect(look(extended, 690)).toEqual({ extension: 1, warning: false });
    expect(look(extended, 691)).toEqual({ extension: 1, warning: true });
    expect(look(extended, 780)).toEqual({ extension: 1, warning: true });
  });

  it("flips exactly at the toggle ticks, extrapolating past the snapshot", () => {
    expect(look(extended, 781)).toEqual({ extension: 0, warning: false });
    expect(look(extended, 1260)).toEqual({ extension: 0, warning: false });
    expect(look(extended, 1261)).toEqual({ extension: 1, warning: false });
    expect(look({ id: "gangplank", phase: 1, since: 781 }, 1261)).toEqual({
      extension: 1,
      warning: false,
    });
  });

  it("returns null for a snapshot it cannot read, and for a level without a plank", () => {
    expect(look({ id: "gangplank", phase: 5, since: 0 }, 10)).toBeNull();
    expect(gangplankLook(loadLevel(getLevel("starter-kitchen"), 2))(extended, 10)).toBeNull();
  });
});
