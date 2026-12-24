import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

  it("comes in once: on the next screen it is there already", () => {
    const { rerender } = render(<Logo key="a" />);
    expect(screen.getByTestId("logo").firstElementChild).toHaveClass("enters");
    rerender(<Logo key="b" />);
    expect(screen.getByTestId("logo").firstElementChild).not.toHaveClass("enters");
  });
});
