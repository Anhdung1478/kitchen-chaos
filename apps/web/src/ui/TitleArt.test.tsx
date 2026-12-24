import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { loadTitleArt, TitleArt } from "./TitleArt";

const css = readFileSync(join(import.meta.dirname, "TitleArt.module.css"), "utf8");

describe("TitleArt", () => {
  it("is decoration that shows the picture once the browser has it, and waits until then", async () => {
    HTMLImageElement.prototype.decode = vi.fn<() => Promise<void>>().mockResolvedValue();
    render(<TitleArt />);
    const art = screen.getByTestId("backdrop");
    expect(art).toHaveAttribute("aria-hidden", "true");
    expect(art).toHaveAttribute("data-waiting");
    expect(art.querySelector("img")).toBeNull();
    await act(async () => loadTitleArt());
    expect(art).not.toHaveAttribute("data-waiting");
    expect(art.querySelector("img")).toHaveAttribute("src", expect.stringContaining("title"));
  });

  it("shows it sharp, whole at the left and on the lacquer ground", () => {
    expect(css).not.toMatch(/filter|blur|opacity/);
    expect(css).toMatch(/object-fit: cover;\s*object-position: left center;/);
    expect(css).toMatch(/\.art\s*\{[^}]*background: var\(--kc-ground\)/);
  });
});
