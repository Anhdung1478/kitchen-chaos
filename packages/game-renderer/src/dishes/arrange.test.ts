import { Group, Mesh, Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../kit";
import { OWN_VESSEL } from "../ingredients/common";
import { getModelMeta, setModelMeta } from "../meta";
import { arrangeContents } from "./arrange";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const ingredient = (k: RendererKit, id: string, look: string): Object3D =>
  k.registry.createSync(`ingredient:${id}:${look}`);
const holder = (k: RendererKit, key: string): Object3D => k.registry.createSync(key);

/** A holder with chosen anchors and no geometry. */
function bare(anchors: Parameters<typeof setModelMeta>[1]["anchors"]): Object3D {
  const group = new Group();
  setModelMeta(group, {
    key: "container:plate",
    family: "container",
    blockout: false,
    anchors,
    footprint: [0.3, 0.3],
  });
  return group;
}

/** An item with the given layer and nothing else. */
function item(layer?: "liquid" | "base" | "topping"): Object3D {
  const object = new Object3D();
  if (layer !== undefined) {
    setModelMeta(object, {
      key: "ingredient:rice:cooked",
      family: "ingredient",
      blockout: false,
      anchors: {},
      footprint: [0.25, 0.25],
      layer,
    });
  }
  return object;
}

const transforms = (items: readonly Object3D[]): string =>
  JSON.stringify(items.map((o) => [o.position.toArray(), o.rotation.toArray(), o.scale.toArray()]));

describe("arrangeContents on a plate", () => {
  it("puts a base at slot 0 at 1.15 times the content scale and the next topping at slot 1, raised 0.03", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const [rice, carrot, onion] = [
      ingredient(k, "rice", "cooked"),
      ingredient(k, "carrot", "chopped"),
      ingredient(k, "onion", "chopped"),
    ] as const;
    arrangeContents(plate, [rice, carrot, onion]);
    expect(rice.parent).toBe(plate);
    expect(rice.position.toArray()).toEqual([0, 0.025, 0]);
    expect(rice.scale.x).toBeCloseTo(0.69, 10);
    expect(rice.scale.y).toBeCloseTo(0.69, 10);
    expect(rice.rotation.y).toBe(0);
    expect(carrot.position.x).toBeCloseTo(0.12, 10);
    expect(carrot.position.y).toBeCloseTo(0.055, 10);
    expect(carrot.position.z).toBeCloseTo(0, 10);
    expect(carrot.scale.x).toBeCloseTo(0.6, 10);
    expect(carrot.rotation.y).toBeCloseTo((72 * Math.PI) / 180, 10);
    expect(onion.position.x).toBeCloseTo(-0.12, 10);
    expect(onion.rotation.y).toBeCloseTo((144 * Math.PI) / 180, 10);
  });

  it("starts the toppings at slot 0, not raised, when there is no base", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const carrot = ingredient(k, "carrot", "chopped");
    const onion = ingredient(k, "onion", "chopped");
    arrangeContents(plate, [carrot, onion]);
    expect(carrot.position.toArray()).toEqual([0, 0.025, 0]);
    expect(onion.position.toArray()).toEqual([0.12, 0.025, 0]);
    expect(onion.scale.x).toBeCloseTo(0.6, 10);
  });

  it("gives six toppings six different positions", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const toppings = ["carrot", "onion", "beef", "herbs", "lettuce", "cucumber"].map((id) =>
      ingredient(k, id, "chopped"),
    );
    arrangeContents(plate, toppings);
    const places = new Set(
      toppings.map((o) =>
        o.position
          .toArray()
          .map((v) => v.toFixed(5))
          .join(","),
      ),
    );
    expect(places.size).toBe(6);
    // The sixth goes back to slot 1, 0.04 higher than the first one there.
    expect(toppings[5]?.position.x).toBeCloseTo(toppings[1]?.position.x ?? NaN, 10);
    expect((toppings[5]?.position.y ?? 0) - (toppings[1]?.position.y ?? 0)).toBeCloseTo(0.04, 10);
  });

  it("has a defined result for more items than slots, with and without a base", () => {
    const k = kit();
    for (const withBase of [false, true]) {
      const plate = holder(k, "container:plate");
      const items = [
        ...(withBase ? [ingredient(k, "rice", "cooked")] : []),
        ...Array.from({ length: 12 }, () => ingredient(k, "carrot", "chopped")),
      ];
      arrangeContents(plate, items);
      const places = new Set(
        items.map((o) =>
          o.position
            .toArray()
            .map((v) => v.toFixed(5))
            .join(","),
        ),
      );
      expect(places.size, `with base ${withBase}`).toBe(items.length);
      for (const o of items) {
        expect(o.parent).toBe(plate);
        expect(o.position.toArray().every(Number.isFinite)).toBe(true);
      }
      // Laps of the four spare slots rise by 0.04 each.
      const last = items[items.length - 1];
      expect(last?.position.y ?? 0).toBeGreaterThan(0.025 + 0.04);
    }
  });
});

describe("arrangeContents with a liquid", () => {
  it("fills a bowl with broth at the liquid height, 1.1 times as wide", () => {
    const k = kit();
    const bowl = holder(k, "container:bowl");
    const broth = ingredient(k, "soup-bones", "cooked");
    arrangeContents(bowl, [broth]);
    expect(broth.parent).toBe(bowl);
    expect(broth.position.toArray()).toEqual([0, 0.12, 0]);
    expect(broth.scale.x).toBeCloseTo(1.1, 10);
    expect(broth.scale.y).toBe(1);
    expect(broth.scale.z).toBeCloseTo(1.1, 10);
  });

  it("follows the layer, not the ingredient: curry sauce is a liquid too, beef is not", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const curry = ingredient(k, "curry-block", "cooked");
    const beef = ingredient(k, "beef", "chopped");
    expect(getModelMeta(curry)?.layer).toBe("liquid");
    arrangeContents(plate, [beef, curry]);
    expect(curry.position.toArray()).toEqual([0, 0.026, 0]);
    expect(curry.scale.x).toBeCloseTo(1, 10);
    expect(beef.position.x).toBeCloseTo(0, 10);
    expect(beef.scale.x).toBeCloseTo(0.6, 10);
  });

  it("keeps liquids out of the topping slots: a base, a liquid and a topping use slots 0 and 1", () => {
    const k = kit();
    const bowl = holder(k, "container:bowl");
    const noodles = ingredient(k, "rice-noodles", "cooked");
    const broth = ingredient(k, "soup-bones", "cooked");
    const beef = ingredient(k, "beef", "chopped");
    arrangeContents(bowl, [beef, broth, noodles]);
    expect(noodles.position.y).toBeGreaterThanOrEqual(0.1); // lifted clear of the broth
    expect(noodles.position.x).toBe(0);
    expect(noodles.scale.x).toBeCloseTo(0.55 * 1.15, 10);
    expect(beef.position.x).toBeCloseTo(0.1, 10);
    expect(beef.position.y).toBeCloseTo(0.16 + (noodles.position.y - 0.1), 10);
  });

  it("separates a second liquid so the two surfaces do not fight", () => {
    const k = kit();
    const bowl = holder(k, "container:bowl");
    const a = ingredient(k, "soup-bones", "cooked");
    const b = ingredient(k, "curry-block", "cooked");
    arrangeContents(bowl, [a, b]);
    expect(b.position.y).toBeGreaterThan(a.position.y);
  });

  it("works in cookware, whose liquid comes from setCookwareLiquid", () => {
    const k = kit();
    const pot = holder(k, "cookware:pot");
    const rice = ingredient(k, "rice", "cooked");
    const carrot = ingredient(k, "carrot", "chopped");
    arrangeContents(pot, [rice, carrot]);
    const slots = getModelMeta(pot)?.anchors.contents ?? [];
    expect(rice.position.toArray()).toEqual([...(slots[0] ?? [])]);
    expect(rice.scale.x).toBeCloseTo(0.55 * 1.15, 10);
    expect(carrot.position.y).toBeCloseTo((slots[1]?.[1] ?? 0) + 0.03, 10);
    expect(pot.getObjectByName("liquid")).toBeDefined();
    expect(pot.getObjectByName("liquid")?.parent).toBe(pot);
  });
});

describe("arrangeContents is a pure function of its inputs", () => {
  it("gives identical transforms when called twice, and does not reorder the children", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const items = [
      ingredient(k, "rice", "cooked"),
      ingredient(k, "carrot", "chopped"),
      ingredient(k, "onion", "chopped"),
      ingredient(k, "curry-block", "cooked"),
    ];
    arrangeContents(plate, items);
    const first = transforms(items);
    const order = plate.children.map((c) => c.uuid);
    arrangeContents(plate, items);
    expect(transforms(items)).toBe(first);
    expect(plate.children.map((c) => c.uuid)).toEqual(order);
  });

  it("gives the same transforms for the same inputs in two separate holders", () => {
    const k = kit();
    const make = (): Object3D[] => [
      ingredient(k, "rice", "cooked"),
      ingredient(k, "beef", "chopped"),
    ];
    const a = make();
    const b = make();
    arrangeContents(holder(k, "container:bowl"), a);
    arrangeContents(holder(k, "container:bowl"), b);
    expect(transforms(a)).toBe(transforms(b));
  });

  it("rewrites every transform, so a stale rotation or scale does not survive", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const rice = ingredient(k, "rice", "cooked");
    rice.rotation.set(1, 2, 3);
    rice.scale.set(5, 6, 7);
    arrangeContents(plate, [rice]);
    expect(rice.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
    expect(rice.scale.toArray()).toEqual([0.69, 0.69, 0.69].map((v) => expect.closeTo(v, 10)));
  });

  it("moves an item from another parent, and leaves the holder's own children alone", () => {
    const k = kit();
    const pot = holder(k, "cookware:pot");
    const before = pot.children.length;
    const elsewhere = new Group();
    const carrot = ingredient(k, "carrot", "chopped");
    elsewhere.add(carrot);
    arrangeContents(pot, [carrot]);
    expect(carrot.parent).toBe(pot);
    expect(elsewhere.children).toHaveLength(0);
    expect(pot.children).toHaveLength(before + 1);
  });

  it("does nothing for no items", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const before = plate.children.length;
    arrangeContents(plate, []);
    expect(plate.children).toHaveLength(before);
  });
});

describe("arrangeContents falls back instead of throwing", () => {
  it("treats an item with no metadata, or no layer, as a topping", () => {
    const plate = bare({
      contents: [
        [0, 0.1, 0],
        [0.2, 0.1, 0],
      ],
      contentScale: 0.5,
    });
    const plain = new Mesh();
    const unlayered = item();
    expect(() => arrangeContents(plate, [plain, unlayered])).not.toThrow();
    expect(plain.position.toArray()).toEqual([0, 0.1, 0]);
    expect(unlayered.position.toArray()).toEqual([0.2, 0.1, 0]);
    expect(plain.scale.x).toBe(0.5);
  });

  it("uses the container defaults for a holder with no metadata or no content anchors", () => {
    const loose = new Object3D();
    const empty = bare({});
    const a = item("base");
    const b = item("topping");
    const c = item("liquid");
    expect(() => arrangeContents(loose, [a, b, c])).not.toThrow();
    expect(a.position.toArray()).toEqual([0, 0.03, 0]);
    expect(a.scale.x).toBeCloseTo(0.6 * 1.15, 10);
    expect(c.position.y).toBe(0.03);
    expect(() => arrangeContents(empty, [item("topping")])).not.toThrow();
  });

  it("stacks everything on the one slot of a pan-like holder, each topping 0.04 higher", () => {
    const pan = bare({ contents: [[-0.12, 0.03, 0]], contentScale: 0.75 });
    const items = [item("base"), item("topping"), item("topping"), item("topping")];
    arrangeContents(pan, items);
    const heights = items.map((o) => o.position.y);
    expect(heights[0]).toBeCloseTo(0.03, 10);
    expect(heights[1]).toBeCloseTo(0.03 + 0.03 + 0.04, 10);
    expect(heights[2]).toBeCloseTo(0.03 + 0.03 + 0.08, 10);
    expect(heights[3]).toBeCloseTo(0.03 + 0.03 + 0.12, 10);
    expect(new Set(items.map((o) => o.position.y)).size).toBe(4);
  });

  it("treats a second base as a topping", () => {
    const plate = bare({
      contents: [
        [0, 0, 0],
        [0.1, 0, 0],
      ],
      contentScale: 1,
    });
    const first = item("base");
    const second = item("base");
    arrangeContents(plate, [first, second]);
    expect(first.position.x).toBe(0);
    expect(first.scale.x).toBeCloseTo(1.15, 10);
    expect(second.position.x).toBeCloseTo(0.1, 10);
    expect(second.scale.x).toBe(1);
  });
});

describe("arrangeContents source", () => {
  it("has no DOM, no randomness and no allocation of arrays or vectors in its body", () => {
    const files = import.meta.glob("./arrange.ts", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    const source = String(Object.values(files)[0]);
    expect(source).not.toMatch(/Math\.random/);
    expect(source).not.toMatch(/\bnew \w+\(/);
    expect(source).not.toMatch(/\.map\(|\.filter\(|\.slice\(|\.concat\(|\[\.\.\./);
  });
});

describe("arrangeContents lifts a base clear of a liquid", () => {
  const top = (o: Object3D, y: number, scaleY: number): number => {
    let max = Number.NEGATIVE_INFINITY;
    o.traverse((n) => {
      if (n instanceof Mesh && n.name !== OWN_VESSEL) {
        n.geometry.computeBoundingBox();
        max = Math.max(max, (n.geometry.boundingBox?.max.y ?? 0) * scaleY);
      }
    });
    return y + max;
  };
  const cases = [
    ["container:plate", "curry-block"],
    ["container:bowl", "soup-bones"],
  ] as const;
  for (const [key, liquidId] of cases) {
    it(`${key}: a flat base's top is 0.05 above the liquid top, idempotent`, () => {
      const k = kit();
      const holderObj = holder(k, key);
      const paper = ingredient(k, "rice-paper", "raw");
      const liquid = ingredient(k, liquidId, "cooked");
      arrangeContents(holderObj, [liquid, paper]);
      const first = transforms([liquid, paper]);
      const liquidTop = top(liquid, liquid.position.y, liquid.scale.y);
      const paperTop = top(paper, paper.position.y, paper.scale.y);
      expect(paperTop - liquidTop).toBeGreaterThanOrEqual(0.05 - 1e-9);
      expect(paperTop - liquidTop).toBeLessThan(0.051);
      arrangeContents(holderObj, [liquid, paper]);
      expect(transforms([liquid, paper])).toBe(first);
    });
  }

  it("leaves a heap of rice where it is, because it stands out of the liquid anyway", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const rice = ingredient(k, "rice", "cooked");
    const curry = ingredient(k, "curry-block", "cooked");
    arrangeContents(plate, [curry, rice]);
    expect(rice.position.y).toBe(0.025);
    expect(top(rice, rice.position.y, rice.scale.y)).toBeGreaterThan(
      top(curry, curry.position.y, curry.scale.y) + 0.02,
    );
  });

  it("takes food out of the bowl or pot of its own, late models too, and leaves other instances in theirs", () => {
    const k = kit();
    for (const id of ["rice", "curry-block", "soup-bones"]) {
      const [placed, other] = [ingredient(k, id, "cooked"), ingredient(k, id, "cooked")];
      // The game puts the model into a holder of its own, sometimes after it was arranged.
      const wrapped = new Group();
      wrapped.add(placed);
      wrapped.userData["kc"] = placed.userData["kc"];
      arrangeContents(holder(k, "container:plate"), [wrapped]);
      expect(placed.getObjectByName(OWN_VESSEL)?.visible, id).toBe(false);
      expect(other.getObjectByName(OWN_VESSEL)?.visible, id).toBe(true);
    }
  });

  it("keeps the base at today's height without a liquid, and toppings keep their offset above it", () => {
    const k = kit();
    const plate = holder(k, "container:plate");
    const rice = ingredient(k, "rice", "cooked");
    const carrot = ingredient(k, "carrot", "chopped");
    arrangeContents(plate, [rice, carrot]);
    expect(rice.position.y).toBe(0.025);
    const bare = carrot.position.y;
    arrangeContents(plate, [ingredient(k, "curry-block", "cooked"), rice, carrot]);
    expect(carrot.position.y - rice.position.y).toBeCloseTo(bare - 0.025, 10);
  });
});
