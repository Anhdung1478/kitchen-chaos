import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

describe("the sign-in screens", () => {
  it("keep the logo, the language switch and the kitchen when one follows another", async () => {
    useSession.setState({ status: "anonymous", user: null, notice: null });
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const kept = () => [
      screen.getByRole("heading", { level: 1 }),
      screen.getByTestId("language-switch-en"),
      screen.getByTestId("backdrop"),
    ];
    const before = kept();
    await userEvent.click(screen.getByTestId("login-to-register"));
    expect(screen.getByTestId("register-submit")).toBeInTheDocument();
    expect(kept()).toEqual(before);
    expect(kept().every((el, i) => el === before[i])).toBe(true);
    expect(before[0]).toHaveFocus();
    await userEvent.click(screen.getByTestId("register-to-login"));
    await userEvent.click(screen.getByTestId("login-to-forgot"));
    expect(kept().every((el, i) => el === before[i])).toBe(true);
    expect(before[0]).toHaveFocus();
  });
});
