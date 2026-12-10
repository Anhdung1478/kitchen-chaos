import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlayerSlot } from "./PlayerSlot";

const PLAYER = { displayName: "Lan", chefId: "basil", ready: true, connected: true, userId: "u1" };

describe("PlayerSlot", () => {
  it("is empty without a player", () => {
    render(<PlayerSlot slot={1} player={null} isHost={false} isYou={false} testId="s" />);
    expect(screen.getByTestId("s")).toHaveAttribute("data-state", "empty");
    expect(screen.getByText("Waiting for a chef…")).toBeInTheDocument();
  });

  it("shows a disconnected host with a crown", () => {
    render(
      <PlayerSlot
        slot={0}
        player={{ ...PLAYER, connected: false }}
        isHost
        isYou={false}
        testId="s"
      />,
    );
    const el = screen.getByTestId("s");
    expect(el).toHaveAttribute("data-host", "true");
    expect(el).toHaveAttribute("data-connected", "false");
    expect(screen.getByRole("img", { name: "Host" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Disconnected" })).toBeInTheDocument();
  });

  it("shows name, ready state, You badge and extra content", () => {
    render(
      <PlayerSlot
        slot={2}
        player={PLAYER}
        isHost={false}
        isYou
        extra={<i>served 3</i>}
        testId="s"
      />,
    );
    const el = screen.getByTestId("s");
    expect(el).toHaveAttribute("data-state", "filled");
    expect(el).toHaveAttribute("data-ready", "true");
    expect(el).toHaveAttribute("data-you", "true");
    expect(el).toHaveAttribute("data-host", "false");
    expect(screen.getByText("Lan")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("served 3")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Chef Basil portrait" })).toBeInTheDocument();
  });

  it("shows not ready", () => {
    render(
      <PlayerSlot slot={3} player={{ ...PLAYER, ready: false }} isHost={false} isYou={false} />,
    );
    expect(screen.getByText("Not ready")).toBeInTheDocument();
  });
});
