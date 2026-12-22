import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PlayerCount } from "../../net/protocol";
import { LevelMiniMap } from "./LevelMiniMap";

describe("LevelMiniMap", () => {
  it("draws starter-kitchen as 14 x 10 cells with a size from the cell prop", () => {
    const { container } = render(
      <LevelMiniMap levelId="starter-kitchen" playerCount={2} cell={6} />,
    );
    expect(container.querySelectorAll("[data-cell]")).toHaveLength(140);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("width", "84");
    expect(svg).toHaveAttribute("height", "60");
  });

  it("colours walls, floor and stations from the map colours", () => {
    const { container } = render(<LevelMiniMap levelId="starter-kitchen" playerCount={2} />);
    const kinds = new Set(
      [...container.querySelectorAll("[data-cell]")].map((c) => c.getAttribute("data-cell")),
    );
    expect([...kinds]).toEqual(expect.arrayContaining(["wall", "floor", "counter", "stove"]));
    expect(container.querySelector('[data-cell="wall"]')).toHaveAttribute("fill", "#8B5E3C");
  });

  it("marks one spawn per player", () => {
    const one = render(<LevelMiniMap levelId="starter-kitchen" playerCount={1} />);
    expect(one.container.querySelectorAll("[data-spawn]")).toHaveLength(1);
    one.unmount();
    const two = render(<LevelMiniMap levelId="starter-kitchen" playerCount={2} />);
    expect(two.container.querySelectorAll("[data-spawn]")).toHaveLength(2);
    two.unmount();
    const four = render(<LevelMiniMap levelId="starter-kitchen" playerCount={4} />);
    expect(four.container.querySelectorAll("[data-spawn]")).toHaveLength(4);
  });

  it("shows the extra stations a bigger team gets", () => {
    const stations = (n: PlayerCount) => {
      const r = render(<LevelMiniMap levelId="night-market" playerCount={n} />);
      const counts: Record<string, number> = {};
      for (const c of r.container.querySelectorAll("[data-cell]")) {
        const k = c.getAttribute("data-cell") ?? "";
        counts[k] = (counts[k] ?? 0) + 1;
      }
      r.unmount();
      return counts;
    };
    expect(JSON.stringify(stations(4))).not.toBe(JSON.stringify(stations(2)));
  });

  it("names the map for assistive technology", () => {
    const { getByRole } = render(<LevelMiniMap levelId="starter-kitchen" playerCount={3} />);
    expect(getByRole("img", { name: "Map of Starter Kitchen for 3 chefs" })).toBeInTheDocument();
  });

  it("names the map for one chef in the singular", () => {
    const { getByRole } = render(<LevelMiniMap levelId="starter-kitchen" playerCount={1} />);
    expect(getByRole("img", { name: "Map of Starter Kitchen for 1 chef" })).toBeInTheDocument();
  });
});
