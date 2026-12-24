import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchResult } from "../../net/protocol";
import { playMotion } from "../../ui/motion";
import { ScoreCount } from "./ScoreCount";

vi.mock("../../ui/motion", () => ({ playMotion: vi.fn() }));

const result = (score: number): MatchResult => ({
  matchId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  levelId: "first-grill",
  playerCount: 1,
  score,
  stars: 0,
  starThresholds: [40, 130, 215],
  ordersCompleted: 0,
  ordersFailed: 0,
  tipsTotal: 0,
  bestCombo: 1,
  players: [],
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(playMotion).mockClear();
});
afterEach(() => void vi.useRealTimers());

describe("ScoreCount", () => {
  it.each([
    [24, 1],
    [0, 0],
  ])("a score of %i flashes gold %i times when the count lands", (score, flashes) => {
    render(<ScoreCount result={result(score)} delay={450} still={false} />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByTestId("results-score-anim")).toHaveTextContent(String(score));
    expect(playMotion).toHaveBeenCalledTimes(flashes);
  });
});
