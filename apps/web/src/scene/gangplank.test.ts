import type { GangplankDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { gangplankVisual } from "./gangplank";

const def: GangplankDef = {
  id: "gangplank",
  extendedSeconds: 10,
  retractedSeconds: 8,
  startsExtended: true,
};

describe("gangplankVisual", () => {
  it("is extended in phase 0 and warns only in the last 1.5 s", () => {
    const env = { id: "gangplank", phase: 0, since: 181 };
    expect(gangplankVisual(env, def, 600)).toEqual({ extension: 1, warning: false });
    expect(gangplankVisual(env, def, 690)).toEqual({ extension: 1, warning: false });
    expect(gangplankVisual(env, def, 691)).toEqual({ extension: 1, warning: true });
  });

  it("is retracted without a warning in phase 1", () => {
    const env = { id: "gangplank", phase: 1, since: 181 };
    expect(gangplankVisual(env, def, 600)).toEqual({ extension: 0, warning: false });
    expect(gangplankVisual(env, def, 2000)).toEqual({ extension: 0, warning: false });
  });
});
