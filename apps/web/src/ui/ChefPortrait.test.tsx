import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChefPortrait } from "./ChefPortrait";

describe("ChefPortrait", () => {
  it("is labelled with the chef's name and sized", () => {
    render(<ChefPortrait chefId="mango" size={48} />);
    const img = screen.getByRole("img", { name: "Chef Mango portrait" });
    expect(img).toHaveAttribute("width", "48");
  });

  it("falls back to the id for an unknown chef", () => {
    render(<ChefPortrait chefId="zed" />);
    expect(screen.getByRole("img", { name: "zed portrait" })).toBeInTheDocument();
  });
});
