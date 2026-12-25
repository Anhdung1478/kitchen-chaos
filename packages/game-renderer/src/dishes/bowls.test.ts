import { Mesh, type BufferGeometry, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import {
  bowlGeometry,
  lacquerBowlGeometry,
  lacquerRimGeometry,
  plateGeometry,
  plateRimGeometry,
} from "../cookware/containers";
import { getStackCounts, setStackCounts } from "../cookware/stacks";
import { createRendererKit, type RendererKit } from "../kit";
import { dressBowls } from "./bowls";

const RAMEN = ["banh-mi", "ramen", "ramen-egg"];

function bowl(kit: RendererKit, menu: readonly string[]): BufferGeometry {
  const model = kit.registry.createSync("container:bowl");
  dressBowls(model, kit, menu);
  if (!(model instanceof Mesh)) throw new Error("the bowl is not a mesh");
  return model.geometry as BufferGeometry;
}

describe("dressBowls", () => {
  it("gives a bowl the dark look where every soup of the menu is ramen, so that it is the finished dish's bowl", () => {
    const kit = createRendererKit();
    const dark = bowl(kit, RAMEN);
    expect(dark).toBe(lacquerBowlGeometry(kit));
    const served = kit.registry.createSync("dish:ramen");
    const geometries: unknown[] = [];
    served.traverse((o) => {
      if (o instanceof Mesh) geometries.push(o.geometry);
    });
    expect(geometries).toContain(dark);
    kit.dispose();
  });

  it.each([
    ["pho", ["pho-bo", "banh-mi"]],
    ["pho and ramen", ["pho-bo", "ramen"]],
    ["no soup", ["banh-mi", "fried-rice"]],
    ["nothing", []],
    ["a recipe it does not know", ["no-such-dish"]],
  ])("leaves the bowl blue and white with %s on the menu", (_name, menu) => {
    const kit = createRendererKit();
    expect(bowl(kit, menu)).toBe(bowlGeometry(kit, false));
    kit.dispose();
  });

  it("changes neither the next bowl nor another model", () => {
    const kit = createRendererKit();
    bowl(kit, RAMEN);
    expect(bowl(kit, [])).toBe(bowlGeometry(kit, false));
    const plate = kit.registry.createSync("container:plate");
    dressBowls(plate, kit, RAMEN);
    expect(plate instanceof Mesh && plate.geometry).toBe(plateGeometry(kit, false));
    kit.dispose();
  });

  it.each([
    ["item:dirty-stack", true],
    ["station:dirty-return", true],
    ["station:sink", true],
    ["station:bowl-stack", false],
    ["station:dish-rack", false],
  ] as const)("darkens the bowls of %s, not its plates, and keeps their counts", (key, dirty) => {
    const kit = createRendererKit();
    const [dressed, plain] = [kit.registry.createSync(key), kit.registry.createSync(key)];
    const colorsOf = (model: Object3D): number[] => {
      const pile = model.getObjectByName("stack");
      if (!(pile instanceof Mesh)) throw new Error("no pile");
      return Array.from((pile.geometry as BufferGeometry).getAttribute("color").array);
    };
    // The pile holds its bowls last, the top one at the very end.
    const top = Array.from(lacquerBowlGeometry(kit, dirty).getAttribute("color").array);
    const rim = lacquerRimGeometry(kit, dirty).getAttribute("color").count * 3;
    for (const s of [dressed, plain]) setStackCounts(s, { plates: 2, bowls: 3 });
    const counts = getStackCounts(plain);
    dressBowls(dressed, kit, RAMEN);
    expect(getStackCounts(dressed)).toEqual(counts);
    const [dark, light] = [colorsOf(dressed), colorsOf(plain)];
    expect(dark).toHaveLength(light.length);
    expect(dark.slice(-top.length)).toEqual(top);
    expect(light.slice(-top.length)).not.toEqual(top);
    const bowls = top.length + 2 * rim;
    expect(dark.slice(-bowls, -top.length)).not.toEqual(light.slice(-bowls, -top.length));
    // The plates under them are as they were.
    const plates =
      counts?.plates === 0
        ? 0
        : 3 *
          (plateRimGeometry(kit, dirty).getAttribute("color").count +
            plateGeometry(kit, dirty).getAttribute("color").count);
    expect(dark.slice(0, plates)).toEqual(light.slice(0, plates));
    expect(dark).toHaveLength(plates + bowls);
    // One bowl left, and one that comes after an empty pile: drawn whole, still dark.
    setStackCounts(dressed, { plates: 0, bowls: 0 });
    setStackCounts(dressed, { plates: 0, bowls: 1 });
    expect(colorsOf(dressed)).toEqual(top);
    kit.dispose();
  });
});
