import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ScreenFrame } from "./ScreenFrame";
import styles from "./ScreenFrame.module.css";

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

  it("fills the page height only in fill mode", () => {
    const { rerender } = render(<ScreenFrame title="Plain">body</ScreenFrame>);
    expect(screen.getByRole("main")).not.toHaveClass(styles.fill!);
    rerender(
      <ScreenFrame title="Filled" fill>
        body
      </ScreenFrame>,
    );
    expect(screen.getByRole("main")).toHaveClass(styles.fill!);
    // The content area is the flex column the screen's own panel grows into.
    expect(screen.getByText("body")).toHaveClass(styles.content!);
  });

  it("has no animation of its own: the route wrapper animates the screen", () => {
    const css = readFileSync(join(import.meta.dirname, "ScreenFrame.module.css"), "utf8");
    expect(css).not.toMatch(/animation|@keyframes/);
  });
});
