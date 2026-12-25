import type * as Content from "@kc/game-content";
import { listLevels } from "@kc/game-content";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlayerCount } from "../../net/protocol";
import { showPictures } from "../../test/pictures";
import { contrastRatio } from "../../ui/contrast";
import { LevelMiniMap } from "./LevelMiniMap";

// A stage whose id is not its theme's name: the starter kitchen's grid with the night market's look.
vi.mock("@kc/game-content", async (importOriginal) => {
  const real = await importOriginal<typeof Content>();
  return {
    ...real,
    hasLevel: (id: string) => id === "first-grill" || real.hasLevel(id),
    getLevel: (id: string) =>
      id === "first-grill"
        ? { ...real.getLevel("starter-kitchen"), id, theme: "night-market" as const }
        : real.getLevel(id),
  };
});

describe("LevelMiniMap", () => {
  it("takes its colours from the level's theme, not from its id", () => {
    const { container } = render(<LevelMiniMap levelId="first-grill" playerCount={1} />);
    expect(container.querySelector('[data-cell="counter"]')).toHaveAttribute("fill", "#3E8B84");
  });

  it("has the one dark floor in every kitchen", () => {
    for (const id of ["starter-kitchen", "night-market", "floating-restaurant"]) {
      const { container } = render(<LevelMiniMap levelId={id} playerCount={1} />);
      expect(container.querySelector('[data-cell="floor"]')).toHaveAttribute("fill", "#4A3328");
    }
  });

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
    expect(container.querySelector('[data-cell="wall"]')).toHaveAttribute("fill", "#E9D8BA");
  });

  it("tells the steel sink of the starter kitchen from its blue counters", () => {
    const { container } = render(<LevelMiniMap levelId="starter-kitchen" playerCount={2} />);
    const fill = (kind: string) =>
      container.querySelector(`[data-cell="${kind}"]`)?.getAttribute("fill") ?? "";
    expect(contrastRatio(fill("sink"), fill("counter"))).toBeGreaterThan(1.7);
  });

  it("draws the rack in the sink's colour in every kitchen, with plates that stand in it", () => {
    for (const { id } of listLevels()) {
      const { container, unmount } = render(<LevelMiniMap levelId={id} playerCount={2} />);
      const fill = (kind: string) =>
        container.querySelector(`[data-cell="${kind}"]`)?.getAttribute("fill");
      expect(fill("dish-rack"), id).toBe(fill("sink"));
      expect(container.querySelectorAll('[data-detail="dish-rack"]'), id).toHaveLength(1);
      unmount();
    }
  });

  it("puts the food of each crate on it, once the pictures have loaded", () => {
    const { container } = render(<LevelMiniMap levelId="starter-kitchen" playerCount={2} />);
    expect(container.querySelectorAll("image")).toHaveLength(0);
    showPictures();
    expect(container.querySelectorAll("image")).toHaveLength(
      container.querySelectorAll('[data-cell="crate"]').length,
    );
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
    expect(getByRole("img", { name: "Map of Full Kitchen for 3 chefs" })).toBeInTheDocument();
  });

  it("names the map for one chef in the singular", () => {
    const { getByRole } = render(<LevelMiniMap levelId="starter-kitchen" playerCount={1} />);
    expect(getByRole("img", { name: "Map of Full Kitchen for 1 chef" })).toBeInTheDocument();
  });
});

describe("LevelMiniMap of the new chapters", () => {
  const draw = (id: string) => {
    const { container } = render(<LevelMiniMap levelId={id} playerCount={2} />);
    return (kind: string) => container.querySelector(`[data-cell="${kind}"]`);
  };

  it("draws the road and the gates of the busy street", () => {
    const cell = draw("zebra-crossing");
    expect(cell("road")).toHaveAttribute("fill", "#9AA1AD");
    expect(cell("gate")).toHaveAttribute("fill", "#F0D27A");
    expect(cell("wall")).toHaveAttribute("fill", "#5D9470");
  });

  it("draws the planks of the balloons over a pale sky", () => {
    const cell = draw("first-flight");
    expect(cell("plank")).toHaveAttribute("fill", "#C9925A");
    expect(cell("water")).toHaveAttribute("fill", "#A9D6F0");
  });

  it("draws the lava of the volcano orange", () => {
    expect(draw("ash-rain")("water")).toHaveAttribute("fill", "#E8741E");
  });

  it("keeps the floating restaurant's water blue-green", () => {
    const { container } = render(<LevelMiniMap levelId="floating-restaurant" playerCount={2} />);
    expect(container.querySelector('[data-cell="water"]')).toHaveAttribute("fill", "#2A85A6");
  });
});
