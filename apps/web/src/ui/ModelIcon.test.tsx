import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { thumbnails } from "../scene/thumbnails";
import { ModelIcon } from "./ModelIcon";

afterEach(() => vi.restoreAllMocks());

describe("ModelIcon", () => {
  it("shows the fallback until the service has the image, then an img with the alt text", () => {
    let url: string | null = null;
    let notify = () => {};
    const get = vi.spyOn(thumbnails, "get").mockImplementation(() => url);
    const request = vi.spyOn(thumbnails, "request").mockImplementation(() => {});
    vi.spyOn(thumbnails, "subscribe").mockImplementation((cb) => {
      notify = cb;
      return () => {};
    });
    render(
      <ModelIcon
        modelKey="dish:banh-mi"
        size={48}
        alt="Bánh mì"
        fallback={<span role="img" aria-label="Bánh mì (placeholder)" />}
      />,
    );
    expect(screen.getByRole("img", { name: "Bánh mì (placeholder)" })).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith("dish:banh-mi", 128);
    url = "data:image/png;base64,AAAA";
    act(() => notify());
    const img = screen.getByRole("img", { name: "Bánh mì" });
    expect(img).toHaveAttribute("src", url);
    expect(screen.queryByRole("img", { name: "Bánh mì (placeholder)" })).toBeNull();
    expect(get).toHaveBeenCalledWith("dish:banh-mi", 128);
  });

  it("keeps the labelled fallback where nothing can be rendered (jsdom has no WebGL)", () => {
    render(
      <ModelIcon
        modelKey="chef:tomato"
        size={32}
        alt="Chef Tomato"
        fallback={<span role="img" aria-label="Chef Tomato" />}
      />,
    );
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByRole("img", { name: "Chef Tomato" }).tagName).toBe("SPAN");
  });
});
