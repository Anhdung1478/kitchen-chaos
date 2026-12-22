import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLanguage } from "../../i18n/language";
import { useMatchHud } from "../../state/matchHud";
import { ScoreBox } from "./ScoreBox";

describe("ScoreBox", () => {
  beforeEach(() => useLanguage.getState().setLang("en"));
  afterEach(() => useMatchHud.getState().reset());

  it("shows the score and no combo chip at ×1", () => {
    useMatchHud.getState().set({ score: 120, combo: 1 });
    render(<ScoreBox pop={null} />);
    const score = screen.getByTestId("hud-score");
    expect(score).toHaveAttribute("data-score", "120");
    expect(score).toHaveTextContent("120");
    expect(screen.queryByTestId("hud-combo")).toBeNull();
  });

  it("shows the combo chip from ×2 and follows the store", () => {
    useMatchHud.getState().set({ score: 40, combo: 2 });
    render(<ScoreBox pop={null} />);
    expect(screen.getByTestId("hud-combo")).toHaveAttribute("data-combo", "2");
    expect(screen.getByTestId("hud-combo")).toHaveTextContent("Combo ×2");
    act(() => useMatchHud.getState().set({ score: 90, combo: 3 }));
    expect(screen.getByTestId("hud-combo")).toHaveAttribute("data-combo", "3");
    expect(screen.getByTestId("hud-score")).toHaveAttribute("data-score", "90");
  });

  it("marks the chip as popping when told a combo rose", () => {
    useMatchHud.getState().set({ combo: 3 });
    render(<ScoreBox pop={3} />);
    expect(screen.getByTestId("hud-combo")).toHaveAttribute("data-pop", "true");
  });

  it("replays the pop when the combo rises again while still popping", () => {
    useMatchHud.getState().set({ combo: 2 });
    const { rerender } = render(<ScoreBox pop={2} />);
    const first = screen.getByTestId("hud-combo");
    act(() => useMatchHud.getState().set({ combo: 3 }));
    rerender(<ScoreBox pop={3} />);
    // A CSS animation starts again only on a new element.
    expect(screen.getByTestId("hud-combo")).not.toBe(first);
    expect(screen.getByTestId("hud-combo")).toHaveAttribute("data-pop", "true");
  });

  it("announces the score politely and as one phrase", () => {
    useMatchHud.getState().set({ score: 55 });
    render(<ScoreBox pop={null} />);
    const live = screen.getByRole("status");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Score 55");
  });
});
