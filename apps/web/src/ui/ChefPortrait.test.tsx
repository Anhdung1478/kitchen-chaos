import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { thumbnails } from "../scene/thumbnails";
import { ChefPortrait } from "./ChefPortrait";

afterEach(() => vi.restoreAllMocks());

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

  it("shows the rendered chef thumbnail, labelled the same, once there is one", () => {
    vi.spyOn(thumbnails, "get").mockReturnValue("data:image/png;base64,AAAA");
    vi.spyOn(thumbnails, "request").mockImplementation(() => {});
    render(<ChefPortrait chefId="mango" size={48} />);
    const img = screen.getByRole("img", { name: "Chef Mango portrait" });
    expect(img.tagName).toBe("IMG");
    expect(img).toHaveAttribute("src", "data:image/png;base64,AAAA");
  });
});
