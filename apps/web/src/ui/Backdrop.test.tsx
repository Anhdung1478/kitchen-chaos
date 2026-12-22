import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Backdrop } from "./Backdrop";

const pictures = () => screen.getByTestId("backdrop").querySelectorAll('[class*="picture"]');

describe("Backdrop", () => {
  it("is decoration, and shows the night market where no chapter is given", () => {
    render(<Backdrop />);
    expect(screen.getByTestId("backdrop")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("backdrop")).toHaveAttribute("data-chapter", "night-market");
    expect(pictures()).toHaveLength(1);
  });

  it("keeps the last picture under the new one when the chapter changes, and no more than that", () => {
    const { rerender } = render(<Backdrop chapter="starter-kitchen" />);
    const first = pictures()[0];
    rerender(<Backdrop chapter="night-market" />);
    expect(pictures()).toHaveLength(2);
    expect(pictures()[0]).toBe(first);
    rerender(<Backdrop chapter="floating-restaurant" />);
    expect(pictures()).toHaveLength(2);
    rerender(<Backdrop chapter="night-market" />);
    expect(pictures()).toHaveLength(2);
    expect(screen.getByTestId("backdrop")).toHaveAttribute("data-chapter", "night-market");
  });
});
