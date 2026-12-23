import { listLevels, UPCOMING_LEVELS } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import type { IngredientId } from "../../keys";
import type { LevelLayout } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { southRuns } from "./basket-parts";
import { findBaskets } from "./baskets";

const STAGES = [...listLevels(), ...UPCOMING_LEVELS]
  .filter((l) => l.theme === "sky-balloons")
  .map(
    (l) =>
      [l.id, layoutFromAscii(l.theme, l.grid, l.crates as Record<string, IngredientId>)] as const,
  );

/** The connected floor areas worked out another way: every cell takes the smallest number among its neighbours. */
function areas(layout: LevelLayout): string[] {
  const label = layout.tiles.map((t, i) => (t === "floor" ? i : -1));
  for (let changed = true; changed;) {
    changed = false;
    label.forEach((own, i) => {
      if (own < 0) return;
      const x = i % layout.width;
      const near = [
        x > 0 ? label[i - 1] : -1,
        x < layout.width - 1 ? label[i + 1] : -1,
        label[i - layout.width],
        label[i + layout.width],
      ];
      for (const other of near) {
        if (other === undefined || other < 0 || other >= (label[i] ?? 0)) continue;
        label[i] = other;
        changed = true;
      }
    });
  }
  const groups = new Map<number, string[]>();
  label.forEach((own, i) => {
    if (own < 0) return;
    const cell = `${i % layout.width},${Math.floor(i / layout.width)}`;
    groups.set(own, [...(groups.get(own) ?? []), cell]);
  });
  return [...groups.values()].map((cells) => cells.join(" "));
}

describe("findBaskets", () => {
  it("knows the five stages of the chapter", () => {
    expect(STAGES.map(([id, layout]) => [id, findBaskets(layout).length])).toEqual([
      ["first-flight", 2],
      ["two-planks", 2],
      ["three-baskets", 3],
      ["paper-windmill", 3],
      ["above-the-clouds", 3],
    ]);
  });

  it.each(STAGES)(
    "%s: the baskets are the connected floor areas, each wall on one",
    (_id, layout) => {
      const baskets = findBaskets(layout);
      expect(baskets.map((b) => b.floor.map((c) => c.join()).join(" "))).toEqual(areas(layout));
      const walls = baskets.flatMap((b) => b.walls.map((c) => c.join()));
      expect(new Set(walls).size).toBe(walls.length);
      expect(walls).toHaveLength(layout.tiles.filter((t) => t === "wall").length);
    },
  );

  it("gives each basket the rectangle round its floor and walls, and the edges the camera sees", () => {
    const rows = ["~~~~~~~", "~#..~~~", "~...~.~", "~##~~.~", "~~~~~~~"];
    const [left, right] = findBaskets(layoutFromAscii("sky-balloons", rows, {}));
    expect(left).toMatchObject({ minX: 1, maxX: 4, minZ: 1, maxZ: 4 });
    expect(right).toMatchObject({ minX: 5, maxX: 6, minZ: 2, maxZ: 4, walls: [] });
    if (left === undefined) throw new Error("no basket");
    expect(southRuns(left)).toEqual([
      { x0: 3, x1: 4, z: 3 },
      { x0: 1, x1: 3, z: 4 },
    ]);
  });

  it("finds none in open sky", () => {
    expect(findBaskets(layoutFromAscii("sky-balloons", ["~~", "~~"], {}))).toEqual([]);
  });
});
