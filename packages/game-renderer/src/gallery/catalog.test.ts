import { describe, expect, it } from "vitest";
import { ALL_MODEL_KEYS, INGREDIENT_IDS, INGREDIENT_LOOKS } from "../keys";
import { catalog } from "./catalog";
import { parseGalleryParams } from "./params";

const cells = (query: string) => catalog(parseGalleryParams(query));

describe("catalog", () => {
  it("gives one row per ingredient and one column per look: 59 cells", () => {
    const all = cells("?family=ingredient");
    expect(all).toHaveLength(59);
    const egg = all.filter((c) => c.key.startsWith("ingredient:egg:"));
    expect(egg).toHaveLength(5);
    expect(new Set(egg.map((c) => c.row)).size).toBe(1);
    expect(egg.map((c) => c.col)).toEqual([0, 1, 2, 3, 4]);
    expect(new Set(all.map((c) => c.row)).size).toBe(INGREDIENT_IDS.length);
    expect(all.map((c) => c.key)).toEqual(
      INGREDIENT_IDS.flatMap((id) =>
        INGREDIENT_LOOKS[id].map((look) => `ingredient:${id}:${look}`),
      ),
    );
  });

  it("filters ingredients by look and drops empty rows", () => {
    const chopped = cells("?family=ingredient&looks=chopped");
    expect(chopped.map((c) => c.key)).toEqual(
      INGREDIENT_IDS.filter((id) => INGREDIENT_LOOKS[id].includes("chopped")).map(
        (id) => `ingredient:${id}:chopped`,
      ),
    );
    expect(chopped.every((c) => c.col === 0)).toBe(true);
    expect(chopped.map((c) => c.row)).toEqual(chopped.map((_, i) => i));
  });

  it("gives 11 stations", () => {
    expect(cells("?family=station")).toHaveLength(11);
  });

  it("covers every key once for family all", () => {
    const all = cells("");
    expect(all.map((c) => c.key).sort()).toEqual([...ALL_MODEL_KEYS].sort());
  });

  it("lays other families out in balanced rows with no cell shared", () => {
    for (const family of ["chef", "dish", "cookware", "container", "item", "tile", "env"]) {
      const list = cells(`?family=${family}`);
      expect(list.length).toBeGreaterThan(0);
      const spots = new Set(list.map((c) => `${c.col},${c.row}`));
      expect(spots.size).toBe(list.length);
    }
    const stations = cells("?family=station");
    expect(Math.max(...stations.map((c) => c.col)) + 1).toBeLessThanOrEqual(8);
  });

  it("uses an explicit key list in the given order, ignoring family and looks", () => {
    const list = cells("?keys=dish:ramen,chef:tomato,station:counter&family=station");
    expect(list.map((c) => c.key)).toEqual(["dish:ramen", "chef:tomato", "station:counter"]);
    expect(list.map((c) => c.col)).toEqual([0, 1, 2]);
    expect(list.every((c) => c.row === 0)).toBe(true);
  });

  it("labels each cell with its key", () => {
    for (const c of cells("?family=dish")) expect(c.label).toBe(c.key);
  });

  it("is deterministic", () => {
    expect(cells("?family=ingredient&looks=raw")).toEqual(cells("?family=ingredient&looks=raw"));
  });
});
