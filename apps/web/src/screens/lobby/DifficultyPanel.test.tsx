import { render, screen, within } from "@testing-library/react";
import { getLevel } from "@kc/game-content";
import { selectProfile } from "@kc/game-core";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useLanguage } from "../../i18n/language";
import { DifficultyPanel } from "./DifficultyPanel";

afterEach(() => act(() => useLanguage.getState().setLang("en")));

describe("DifficultyPanel", () => {
  it("shows the starter kitchen's numbers for three chefs", () => {
    render(<DifficultyPanel levelId="starter-kitchen" playerCount={3} />);
    const profile = selectProfile(getLevel("starter-kitchen"), 3);
    const panel = screen.getByTestId("lobby-difficulty");
    expect(panel).toHaveAttribute("data-player-count", "3");
    expect(within(panel).getByText("With 3 chefs")).toBeInTheDocument();
    expect(
      within(panel).getByText(`New order every ${profile.orderInterval} s`),
    ).toBeInTheDocument();
    expect(
      within(panel).getByText(`Up to ${profile.maxActiveOrders} orders at once`),
    ).toBeInTheDocument();
    for (const score of profile.starThresholds) {
      expect(within(panel).getByText(String(score))).toBeInTheDocument();
    }
    expect(within(panel).getAllByRole("img", { name: /star/i })).toHaveLength(3);
    const rows = within(within(panel).getByTestId("lobby-difficulty-menu")).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("Special bánh mì")).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText("Special fried rice")).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText(/Easy|Medium|Hard/)).toBeInTheDocument();
    expect(within(panel).getByText(/Match length: \d+:\d\d/)).toBeInTheDocument();
  });

  it("shows one chef the one-player numbers, in the singular", () => {
    render(<DifficultyPanel levelId="starter-kitchen" playerCount={1} />);
    const profile = selectProfile(getLevel("starter-kitchen"), 1);
    const panel = screen.getByTestId("lobby-difficulty");
    expect(within(panel).getByText("With 1 chef")).toBeInTheDocument();
    for (const score of profile.starThresholds) {
      expect(within(panel).getByText(String(score))).toBeInTheDocument();
    }
  });

  it("is in Vietnamese with the Vietnamese dish names", () => {
    act(() => useLanguage.getState().setLang("vi"));
    render(<DifficultyPanel levelId="starter-kitchen" playerCount={3} />);
    const panel = screen.getByTestId("lobby-difficulty");
    expect(within(panel).getByText(/^Cứ \d+ giây có đơn mới$/)).toBeInTheDocument();
    expect(within(panel).getByText("Bánh mì đặc biệt")).toBeInTheDocument();
    expect(within(panel).getByText("Cơm chiên thập cẩm")).toBeInTheDocument();
  });

  it("follows the player count and lists extra stations only for teams that get them", () => {
    const { rerender } = render(<DifficultyPanel levelId="night-market" playerCount={2} />);
    const panel = () => screen.getByTestId("lobby-difficulty");
    expect(within(panel()).queryByText(/Extra stations/)).toBeNull();
    rerender(<DifficultyPanel levelId="night-market" playerCount={4} />);
    expect(panel()).toHaveAttribute("data-player-count", "4");
    expect(within(panel()).getByText("With 4 chefs")).toBeInTheDocument();
    expect(within(panel()).getByText(/Extra stations/)).toBeInTheDocument();
  });

  it("does not throw for a level the content does not know", () => {
    render(<DifficultyPanel levelId="nowhere" playerCount={2} />);
    expect(screen.getByTestId("lobby-difficulty")).toHaveTextContent("nowhere");
  });
});
