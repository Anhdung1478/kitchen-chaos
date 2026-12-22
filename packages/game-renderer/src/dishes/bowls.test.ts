import { InstancedMesh, Mesh, type BufferGeometry, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import {
  bowlGeometry,
  lacquerBowlGeometry,
  lacquerRimGeometry,
  plateGeometry,
} from "../cookware/containers";
import { setStackCounts } from "../cookware/stacks";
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
  ] as const)("darkens the bowls of %s, not its plates, and keeps their counts", (key, dirty) => {
    const kit = createRendererKit();
    const parts = (model: Object3D, kind: "plate" | "bowl") => {
      const all: { geometry: unknown; count: number; visible: boolean }[] = [];
      model.traverse((o) => {
        if (o instanceof InstancedMesh && o.name.startsWith(`stack-${kind}`)) {
          all.push({ geometry: o.geometry, count: o.count, visible: o.visible });
        }
      });
      return all;
    };
    const counts = (list: ReturnType<typeof parts>) => list.map((p) => [p.count, p.visible]);
    const [dressed, plain] = [kit.registry.createSync(key), kit.registry.createSync(key)];
    for (const s of [dressed, plain]) setStackCounts(s, { plates: 2, bowls: 3 });
    dressBowls(dressed, kit, RAMEN);
    const [full, rim] = [lacquerBowlGeometry(kit, dirty), lacquerRimGeometry(kit, dirty)];
    expect(parts(dressed, "bowl").map((p) => p.geometry)).toEqual([rim, full]);
    expect(counts(parts(dressed, "bowl"))).toEqual(counts(parts(plain, "bowl")));
    expect(parts(dressed, "plate")).toEqual(parts(plain, "plate"));
    // One bowl left: drawn whole, still dark.
    setStackCounts(dressed, { plates: 0, bowls: 1 });
    expect(parts(dressed, "bowl")[0]).toEqual({ geometry: full, count: 1, visible: true });
    expect(parts(plain, "bowl").map((p) => p.geometry)).not.toContain(full);
    kit.dispose();
  });
});
