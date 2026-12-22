import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { showPictures } from "../test/pictures";
import { ModelIcon } from "./ModelIcon";

const icon = (modelKey: string) => (
  <ModelIcon
    modelKey={modelKey}
    size={48}
    alt="Bánh mì"
    fallback={<span role="img" aria-label="Bánh mì (placeholder)" />}
  />
);

describe("ModelIcon", () => {
  it("shows the labelled fallback until the pictures have loaded, then an img with the alt text", () => {
    render(icon("dish:banh-mi"));
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByRole("img", { name: "Bánh mì (placeholder)" })).toBeInTheDocument();
    showPictures();
    const img = screen.getByRole("img", { name: "Bánh mì" });
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toMatch(/food\.webp/);
    expect(screen.queryByRole("img", { name: "Bánh mì (placeholder)" })).toBeNull();
  });

  it("keeps the fallback for a model without a picture", () => {
    showPictures();
    render(icon("dish:nope"));
    expect(screen.getByRole("img").tagName).toBe("SPAN");
  });
});
