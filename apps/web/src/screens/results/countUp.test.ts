import { describe, expect, it } from "vitest";
import type { MatchResult, MatchSaved } from "../../net/protocol";
import { savingStatus } from "./countUp";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const result = { matchId: ID } as MatchResult;

describe("savingStatus", () => {
  const saved = (matchId: string): MatchSaved => ({ matchId, personalBests: {}, openedStages: [] });
  it("is saving until a matching saved arrives", () => {
    expect(savingStatus(result, null, 2000)).toBe("saving");
    expect(savingStatus(result, saved(OTHER), 2000)).toBe("saving");
  });
  it("is delayed after 10 s without a match", () => {
    expect(savingStatus(result, null, 11000)).toBe("delayed");
    expect(savingStatus(result, saved(OTHER), 11000)).toBe("delayed");
  });
  it("is saved when it matches, at any time", () => {
    expect(savingStatus(result, saved(ID), 500)).toBe("saved");
    expect(savingStatus(result, saved(ID), 20000)).toBe("saved");
  });
});
