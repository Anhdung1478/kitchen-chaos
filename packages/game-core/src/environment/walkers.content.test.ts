// The walkers on the real stages where they walk beside a road, with the real content: no push may
// bring a chef onto the road (milestone-12.md §B9, 2).
import { UPCOMING_LEVELS, type LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { pushedOntoRoad } from "../testing/street";

/** Every stage with both walkers and cars. */
const STAGES: LevelDef[] = UPCOMING_LEVELS.filter((l) =>
  (["walkers", "cars"] as const).every((id) => l.environment.some((m) => m.id === id)),
);

describe("the stages with walkers and cars", () => {
  it("has Rush Hour", () => {
    expect(STAGES.map((l) => l.id)).toContain("rush-hour");
  });

  it.each(STAGES.map((l) => [l.id, l] as const))("%s: nobody is pushed onto the road", (_id, l) => {
    const r = pushedOntoRoad(l, 5000, 12);
    expect(r.cases).toBe(5000);
    expect(r.pushed).toBeGreaterThan(500);
    expect(r.onRoad.length, r.onRoad.slice(0, 3).join("\n")).toBe(0);
  });
});
