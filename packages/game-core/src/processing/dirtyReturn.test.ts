import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { newMatch } from "../testing/match";
import { scheduleDirtyReturn } from "./dirtyReturn";

useFixtureContent();

describe("scheduleDirtyReturn", () => {
  it("schedules the dirty container dirtyReturnSeconds (420 ticks) later", () => {
    const state = newMatch();
    state.tick = 500;
    scheduleDirtyReturn(state, "bowl");
    expect(state.pendingReturns).toEqual([{ kind: "bowl", atTick: 920 }]);
  });
});
