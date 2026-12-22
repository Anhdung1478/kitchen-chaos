import { Mesh } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../kit";
import { liquidFor, setCookwareLiquid } from "./liquid";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const liquidOf = (root: { getObjectByName(name: string): unknown }): Mesh => {
  const found = root.getObjectByName("liquid");
  if (!(found instanceof Mesh)) throw new Error("no liquid child");
  return found;
};

describe("liquidFor", () => {
  it("follows the table", () => {
    expect(liquidFor("pot", [])).toBe("none");
    expect(liquidFor("pot", [{ ingredient: "rice", state: "raw" }])).toBe("water");
    expect(
      liquidFor("pot", [
        { ingredient: "soup-bones", state: "cooked" },
        { ingredient: "rice-noodles", state: "cooked" },
      ]),
    ).toBe("broth");
    expect(liquidFor("pot", [{ ingredient: "curry-block", state: "cooked" }])).toBe("curry");
    expect(liquidFor("pot", [{ ingredient: "rice", state: "cooked" }])).toBe("rice");
    expect(
      liquidFor("pot", [
        { ingredient: "rice", state: "cooked" },
        { ingredient: "carrot", state: "cooked" },
      ]),
    ).toBe("water");
    expect(liquidFor("pan", [{ ingredient: "egg", state: "raw" }])).toBe("oil");
    expect(liquidFor("pot", [{ ingredient: "rice", state: "burnt" }])).toBe("none");
    expect(liquidFor("pan", [{ ingredient: "egg", state: "burnt" }])).toBe("none");
    expect(liquidFor("steamer", [{ ingredient: "rice", state: "raw" }])).toBe("water");
    expect(liquidFor("pan", [])).toBe("none");
  });
});

describe("setCookwareLiquid", () => {
  it("is hidden by default, shows the broth geometry, and hides again", () => {
    const k = kit();
    const pot = k.registry.createSync("cookware:pot");
    expect(liquidOf(pot).visible).toBe(false);
    setCookwareLiquid(pot, "broth");
    expect(liquidOf(pot).visible).toBe(true);
    expect(liquidOf(pot).geometry).toBe(k.geometries.peek("liquid:pot:broth"));
    setCookwareLiquid(pot, "none");
    expect(liquidOf(pot).visible).toBe(false);
  });

  it("uses a different cached geometry per kind and a shared liquid material", () => {
    const k = kit();
    const pot = k.registry.createSync("cookware:pot");
    const seen = new Set<unknown>();
    for (const kind of ["water", "broth", "curry", "rice", "oil"] as const) {
      setCookwareLiquid(pot, kind);
      seen.add(liquidOf(pot).geometry);
      expect(liquidOf(pot).material).toBe(k.materials.liquid);
    }
    expect(seen.size).toBe(5);
  });

  it("puts something to know it by on the broth, the curry and the rice of a pot, and nothing on water or oil", () => {
    const k = kit();
    k.registry.createSync("cookware:pot");
    const heightOf = (kind: string): number => {
      const geometry = k.geometries.peek(`liquid:pot:${kind}`);
      geometry?.computeBoundingBox();
      return geometry?.boundingBox?.max.y ?? 0;
    };
    const flat = heightOf("water");
    expect(heightOf("oil")).toBeCloseTo(flat);
    for (const kind of ["broth", "curry", "rice"]) {
      expect(heightOf(kind), kind).toBeGreaterThan(flat + 0.01);
    }
  });

  it("leaves other instances alone and is idempotent", () => {
    const k = kit();
    const a = k.registry.createSync("cookware:pot");
    const b = k.registry.createSync("cookware:pot");
    const before = liquidOf(b).geometry;
    setCookwareLiquid(a, "curry");
    setCookwareLiquid(a, "curry");
    expect(liquidOf(a).geometry).toBe(k.geometries.peek("liquid:pot:curry"));
    expect(liquidOf(b).visible).toBe(false);
    expect(liquidOf(b).geometry).toBe(before);
    expect(k.geometries.peek("liquid:pot:curry")?.getAttribute("position").count).toBeGreaterThan(
      0,
    );
  });

  it("shows only water in a steamer and oil in a pan, and ignores models without a liquid", () => {
    const k = kit();
    const steamer = k.registry.createSync("cookware:steamer");
    setCookwareLiquid(steamer, "broth");
    expect(liquidOf(steamer).geometry).toBe(k.geometries.peek("liquid:steamer:water"));
    const pan = k.registry.createSync("cookware:pan");
    setCookwareLiquid(pan, "oil");
    expect(liquidOf(pan).visible).toBe(true);
    expect(() =>
      setCookwareLiquid(k.registry.createSync("container:plate"), "water"),
    ).not.toThrow();
  });

  it("does not dispose shared resources when an instance goes away", () => {
    const k = kit();
    const a = k.registry.createSync("cookware:pot");
    setCookwareLiquid(a, "water");
    const geometry = liquidOf(a).geometry;
    const disposedBefore = k.geometries.stats().disposed + k.materials.stats().disposed;
    a.removeFromParent();
    a.traverse((o) => o.removeFromParent());
    expect(k.geometries.stats().disposed + k.materials.stats().disposed).toBe(disposedBefore);
    expect(k.geometries.peek("liquid:pot:water")).toBe(geometry);
    expect(liquidOf(k.registry.createSync("cookware:pot")).geometry).toBe(geometry);
  });
});
