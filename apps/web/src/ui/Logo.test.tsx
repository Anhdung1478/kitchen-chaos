import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Logo } from "./Logo";

describe("Logo", () => {
  it("is the heading of its screen, named after the game", () => {
    render(<Logo />);
    expect(screen.getByRole("heading", { level: 1, name: "Kitchen Chaos" })).toBeInTheDocument();
  });

  it("can stand on a screen with a heading of its own", () => {
    render(<Logo as="p" />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByTestId("logo")).toHaveTextContent("Kitchen Chaos");
  });

  it("comes in once: on the next screen its motion goes on, and does not start again", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const drawn = () => screen.getByTestId("logo").firstElementChild as HTMLElement;
    const { rerender } = render(<Logo key="a" />);
    expect(drawn().style.animationDelay).toBe("0ms");
    now.mockReturnValue(1500);
    rerender(<Logo key="b" />);
    expect(drawn().style.animationDelay).toBe("-500ms");
    now.mockRestore();
  });
});
