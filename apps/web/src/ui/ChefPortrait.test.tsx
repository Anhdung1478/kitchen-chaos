import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { showPictures } from "../test/pictures";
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

  it("shows the picture of the chef's model, labelled the same, once it has loaded", () => {
    showPictures();
    render(<ChefPortrait chefId="mango" size={48} />);
    const img = screen.getByRole("img", { name: "Chef Mango portrait" });
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toMatch(/chefs\.webp/);
  });
});
