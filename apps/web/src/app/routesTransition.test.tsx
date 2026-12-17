import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSession } from "../state/session";
import { AppRoutes } from "./routes";
import styles from "./ScreenTransition.module.css";

vi.mock("../screens/game/GameScreen", () => ({
  GameScreen: () => <div data-testid="game-stub" />,
}));

beforeEach(() => {
  useSession.setState({
    status: "authenticated",
    user: { id: "1", username: "u", displayName: "U", chefId: "tomato" },
    notice: null,
  });
});

describe("screen transition per route", () => {
  it("does not animate the match screen, whose fixed layers an animated wrapper would move", () => {
    render(
      <MemoryRouter initialEntries={["/game"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("game-stub")).toBeInTheDocument();
    expect(screen.getByTestId("screen-transition")).not.toHaveClass(styles.enter!);
  });

  it("animates the other screens", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("screen-transition")).toHaveClass(styles.enter!);
  });
});
