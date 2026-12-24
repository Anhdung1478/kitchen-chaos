import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StarRating } from "./StarRating";

describe("StarRating", () => {
  it("labels the rating and fills that many stars", () => {
    const { container } = render(<StarRating stars={2} />);
    expect(screen.getByRole("img", { name: "2 of 3 stars" })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-filled="true"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-filled="false"]')).toHaveLength(1);
  });

  it("shows a caption under each star", () => {
    render(<StarRating stars={1} captions={["100", "200", "300"]} />);
    expect(screen.getByText("200")).toBeInTheDocument();
  });

  it("bursts round each star won as it comes, and round no other", () => {
    const { container, rerender } = render(<StarRating stars={2} reveal={900} />);
    const rays = container.querySelectorAll("path");
    expect(rays).toHaveLength(2);
    expect(rays[0]?.getAttribute("d")?.match(/M/g)).toHaveLength(12);
    rerender(<StarRating stars={2} />);
    expect(container.querySelectorAll("path")).toHaveLength(0);
  });
});
