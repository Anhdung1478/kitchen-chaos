import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { KeyCap } from "./KeyCap";

describe("KeyCap", () => {
  it("shows its label", () => {
    render(<KeyCap label="E" />);
    expect(screen.getByText("E")).toBeInTheDocument();
  });

  it("renders an ellipsis while capturing", () => {
    render(<KeyCap label="E" state="capturing" />);
    expect(screen.getByText("…")).toBeInTheDocument();
    expect(screen.queryByText("E")).not.toBeInTheDocument();
  });

  it("renders a dash when empty", () => {
    render(<KeyCap label="E" state="empty" />);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("is a button when clickable", async () => {
    const onClick = vi.fn();
    render(<KeyCap label="Space" onClick={onClick} />);
    await userEvent.click(screen.getByRole("button", { name: "Space" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
