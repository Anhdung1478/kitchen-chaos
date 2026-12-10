import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ScreenFrame } from "./ScreenFrame";

describe("ScreenFrame", () => {
  it("shows the title and content, with no back button by default", () => {
    render(<ScreenFrame title="Settings">body</ScreenFrame>);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("body")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("calls onBack from the back button", async () => {
    const onBack = vi.fn();
    render(
      <ScreenFrame title="Settings" onBack={onBack}>
        x
      </ScreenFrame>,
    );
    await userEvent.click(screen.getByTestId("nav-back"));
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
