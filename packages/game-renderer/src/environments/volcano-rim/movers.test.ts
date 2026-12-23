import { InstancedMesh, Matrix4, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel, type LevelView } from "../level-builder";

const kits: RendererKit[] = [];
function level(): LevelView {
  const kit = createRendererKit();
  kits.push(kit);
  return buildLevel(kit, fixtureLayoutOf("volcano-rim"));
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

function instances(view: LevelView, key: string): Vector3[] {
  const mesh = view.root.getObjectByName("movers")?.getObjectByName(key);
  if (!(mesh instanceof InstancedMesh)) throw new Error(`no ${key}`);
  if (!mesh.visible) return [];
  const matrix = new Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  });
}

describe("the eruption", () => {
  it("lays a shadow on every marked tile and drops the ember in the last of its growth", () => {
    const view = level();
    view.setEruption({
      rumble: 0,
      shadows: [
        { x: 2, y: 3, grown: 0.2 },
        { x: 4, y: 5, grown: 0.8 },
      ],
      fires: [],
    });
    expect(instances(view, "hazard:shadow").map((p) => [p.x, p.z])).toEqual([
      [2.5, 3.5],
      [4.5, 5.5],
    ]);
    const [ember, ...others] = instances(view, "hazard:ember");
    expect(others).toHaveLength(0);
    expect([ember?.x, ember?.z]).toEqual([4.5, 5.5]);
    expect(ember?.y).toBeCloseTo(3.2, 5);
  });

  it("shows the burning tiles, swells the glow with the rumble, and clears everything again", () => {
    const view = level();
    const glow = view.root.getObjectByName("cone-glow") as Object3D;
    view.setEruption({ rumble: 1, shadows: [], fires: [{ x: 7, y: 8 }] });
    expect(instances(view, "hazard:floor-fire").map((p) => p.toArray())).toEqual([[7.5, 0, 8.5]]);
    expect(glow.scale.x).toBe(2);
    view.setEruption({ rumble: 0, shadows: [], fires: [] });
    for (const key of ["hazard:shadow", "hazard:ember", "hazard:floor-fire"])
      expect(instances(view, key)).toEqual([]);
    expect(glow.scale.x).toBe(1);
  });
});
