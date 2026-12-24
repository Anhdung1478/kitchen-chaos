import {
  Box3,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type MeshBasicMaterial,
  type Object3D,
  type ShaderMaterial,
} from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { floorGeometry } from "../../stations/tiles";
import { BUDGETS } from "../../style/proportions";
import { measure } from "../../testing/model-assertions";
import type { EruptionPose } from "../../types";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel, type LevelView } from "../level-builder";
import { EMBER_RADIUS } from "./hazards";
import { CAPACITY } from "./movers";

const kits: RendererKit[] = [];
function kit(reducedMotion = false): RendererKit {
  const k = createRendererKit({ reducedMotion });
  kits.push(k);
  return k;
}
const level = (k = kit()): LevelView => buildLevel(k, fixtureLayoutOf("volcano-rim"));
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const pose = (part: Partial<EruptionPose>): EruptionPose => ({
  rumble: 0,
  shadows: [],
  fires: [],
  ...part,
});

function instanced(view: LevelView, name: string): InstancedMesh {
  const mesh = view.root.getObjectByName(name);
  if (!(mesh instanceof InstancedMesh)) throw new Error(`no ${name}`);
  return mesh;
}

/** Where each drawn copy is, and how large. */
function copies(view: LevelView, name: string): { at: number[]; scale: number }[] {
  const mesh = instanced(view, name);
  if (!mesh.visible) return [];
  const matrix = new Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix);
    return {
      at: new Vector3().setFromMatrixPosition(matrix).toArray(),
      scale: new Vector3().setFromMatrixScale(matrix).x,
    };
  });
}

describe("the shadow", () => {
  it("rings every marked tile in full size and fills the ring as it grows", () => {
    const view = level();
    const sizes: number[] = [];
    for (const grown of [0, 0.25, 0.5, 0.75, 1]) {
      view.setEruption(pose({ shadows: [{ x: 2, y: 3, grown }] }));
      const [ring] = copies(view, "shadow-ring");
      expect([ring?.at[0], ring?.at[2], ring?.scale]).toEqual([2.5, 3.5, 1]);
      const [fill] = copies(view, "shadow-fill");
      expect([fill?.at[0], fill?.at[2]]).toEqual([2.5, 3.5]);
      expect(fill?.at[1] ?? 1).toBeLessThan(ring?.at[1] ?? 0);
      sizes.push(fill?.scale ?? 0);
    }
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBe(5);
    // Full, it reaches the ring's inner edge.
    expect(sizes.at(-1)).toBe(1);
    const radius = (name: string): number =>
      new Box3().setFromObject(new Mesh(instanced(view, name).geometry)).max.x;
    expect(radius("shadow-fill")).toBeLessThan(radius("shadow-ring"));
    expect(radius("shadow-ring")).toBeLessThan(0.5);
  });
});

/** What a player who sees no colours has to go by: measured on the colours that the drawn meshes carry. */
describe("without any colour, by brightness alone", () => {
  /** Relative luminance, with the offset of a contrast ratio. */
  const brightness = ({ r, g, b }: Color): number => 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;

  /**
   * The darkest and the lightest colour that the meshes of this name show to the sky, no further than `within` from
   * their middle. The joints between the floor's stones lie deeper and do not count: they are thin, and darker still.
   */
  function tones(
    view: Pick<LevelView, "root">,
    name: string,
    within = 1,
  ): { dark: number; light: number } {
    const seen: number[] = [];
    view.root.traverse((mesh) => {
      if (!(mesh instanceof Mesh) || mesh.name !== name) return;
      const [at, normal, color] = ["position", "normal", "color"].map((attribute) =>
        (mesh.geometry as BufferGeometry).getAttribute(attribute),
      ) as [BufferAttribute, BufferAttribute, BufferAttribute];
      const tint = (mesh.material as MeshBasicMaterial).color;
      for (let i = 0; i < at.count; i += 1) {
        if (normal.getY(i) < 0.9 || at.getY(i) < -1e-4) continue;
        if (Math.hypot(at.getX(i), at.getZ(i)) > within) continue;
        seen.push(brightness(new Color().fromBufferAttribute(color, i).multiply(tint)));
      }
    });
    expect(seen.length, name).toBeGreaterThan(0);
    return { dark: Math.min(...seen), light: Math.max(...seen) };
  }

  /** Of each of the two tiles that the floor is laid of in turn. */
  const floorTones = (): { dark: number; light: number }[] =>
    [false, true].map((alternate) => {
      const k = kit();
      const root = new Group();
      const tile = new Mesh(floorGeometry(k, "volcano-rim", alternate), k.materials.matte);
      tile.name = "floor";
      return tones({ root: root.add(tile) }, "floor");
    });

  it("a shadow stands out from the floor: its rim is far lighter, its inside far darker", () => {
    const view = level();
    for (const floor of floorTones()) {
      for (const shadow of ["shadow-ring", "shadow-fill"].map((name) => tones(view, name))) {
        expect(shadow.light / floor.light).toBeGreaterThan(4);
        expect(floor.dark / shadow.dark).toBeGreaterThan(2.5);
      }
    }
  });

  it.each(["high", "low"] as const)("lava stands out from the floor at %s quality", (quality) => {
    const k = kit();
    k.setQuality(quality);
    const view = level(k);
    const { uniforms } = (view.root.getObjectByName("env-lava") as Mesh).material as ShaderMaterial;
    const lava = (name: string): number => brightness(uniforms[name]?.value as Color);
    for (const { light } of floorTones()) {
      // The line along every shore, then the plates: even the duller of their two tones.
      expect(lava("uSeam") / light).toBeGreaterThan(2.5);
      expect(lava("uPlateA") / light).toBeGreaterThan(1.25);
      expect(lava("uPlateB") / light).toBeGreaterThan(1.25);
    }
  });

  it("a burnt tile is no landing shadow: a duller rim, and a glow where the shadow is black", () => {
    const view = level();
    const rim = (name: string): number => tones(view, name).light;
    expect(rim("shadow-ring") / rim("hazard:floor-fire")).toBeGreaterThan(2);
    const middle = (name: string): number => tones(view, name, 0.3).light;
    expect(middle("hazard:floor-fire") / middle("shadow-fill")).toBeGreaterThan(5);
  });
});

describe("the ember", () => {
  it("falls onto its tile in the last 0.4 of the shadow's growth, and only then", () => {
    const view = level();
    const heightAt = (grown: number): number | undefined => {
      view.setEruption(
        pose({
          shadows: [
            { x: 2, y: 3, grown: 0.1 },
            { x: 4, y: 5, grown },
          ],
        }),
      );
      const embers = copies(view, "hazard:ember");
      expect(embers.length).toBeLessThanOrEqual(1);
      if (embers[0] !== undefined) expect([embers[0].at[0], embers[0].at[2]]).toEqual([4.5, 5.5]);
      return embers[0]?.at[1];
    };
    for (const grown of [0, 0.3, 0.59]) expect(heightAt(grown)).toBeUndefined();
    const heights = [0.61, 0.7, 0.8, 0.9, 1].map((g) => heightAt(g) ?? 0);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    expect(heights[0]).toBeGreaterThan(5);
    // It lands on the floor, not in it.
    expect(heights.at(-1)).toBeCloseTo(EMBER_RADIUS, 5);
  });
});

describe("the burning tiles", () => {
  it("lie on their tiles, and clear away with everything else", () => {
    const view = level();
    view.setEruption(
      pose({ rumble: 1, shadows: [{ x: 1, y: 2, grown: 1 }], fires: [{ x: 7, y: 8 }] }),
    );
    expect(copies(view, "hazard:floor-fire")).toEqual([{ at: [7.5, 0, 8.5], scale: 1 }]);
    view.setEruption(pose({}));
    for (const name of ["shadow-ring", "shadow-fill", "hazard:ember", "hazard:floor-fire"])
      expect(instanced(view, name).visible, name).toBe(false);
  });

  it("lie flat enough to walk past, inside their tile", () => {
    const { box } = measure(kit().registry.createSync("hazard:floor-fire"));
    expect(Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z)).toBeLessThanOrEqual(0.5);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.03);
    expect(box.max.y).toBeLessThan(0.2);
  });

  it("with ten embers and forty fires stay a small part of a frame", () => {
    const view = level();
    view.setEruption(
      pose({
        shadows: Array.from({ length: 10 }, (_, i) => ({ x: 1 + i, y: 2, grown: 0.9 })),
        fires: Array.from({ length: CAPACITY }, (_, i) => ({ x: 1 + (i % 15), y: 3 + (i % 5) })),
      }),
    );
    const movers = view.root.getObjectByName("movers") as Object3D;
    expect(measure(movers).drawCalls).toBeLessThanOrEqual(5);
    expect(triangleCount(movers)).toBeLessThanOrEqual((BUDGETS.frame.triangles ?? 0) * 0.1);
    // More than there is room for: no error, and nothing over the capacity.
    const many = Array.from({ length: CAPACITY + 5 }, () => ({ x: 1, y: 2, grown: 1 }));
    expect(() => view.setEruption(pose({ shadows: many, fires: many }))).not.toThrow();
    for (const name of ["shadow-ring", "shadow-fill", "hazard:ember", "hazard:floor-fire"])
      expect(instanced(view, name).count, name).toBe(CAPACITY);
  });
});

describe("the rumble", () => {
  it("swells the glow on the cone, and lets it sink again", () => {
    const view = level();
    const glow = view.root.getObjectByName("cone-glow") as Object3D;
    const scales = [0, 0.5, 1, 0].map((rumble) => {
      view.setEruption(pose({ rumble }));
      return glow.scale.x;
    });
    expect(scales).toEqual([1, 1.5, 2, 1]);
  });

  it("swells the halo with the glow, about the crater, and leaves the lamps' halos alone", () => {
    const view = level();
    const glow = view.root.getObjectByName("cone-glow") as Object3D;
    const halos = view.root.getObjectByName("env-halos") as InstancedMesh;
    const at = (i: number): Matrix4 => {
      const matrix = new Matrix4();
      halos.getMatrixAt(i, matrix);
      return matrix;
    };
    const lamps = (): number[][] =>
      Array.from({ length: halos.count - 1 }, (_, i) => at(i + 1).toArray());
    const [rest, still] = [at(0), lamps()];
    expect(still.length).toBeGreaterThan(5);
    for (const rumble of [0.5, 1, 0]) {
      view.setEruption(pose({ rumble }));
      glow.updateMatrix();
      const from = new Matrix4().makeTranslation(glow.position).invert();
      const expected = glow.matrix.clone().multiply(from).multiply(rest);
      at(0).elements.forEach((v, i) => expect(v).toBeCloseTo(expected.elements[i] ?? NaN, 5));
      expect(lamps()).toEqual(still);
    }
  });

  const heights = (view: LevelView): number[] =>
    copies(view, "env-stones").map((s) => s.at[1] ?? 0);

  it("makes the stones hop, higher with more of it, and lie down after it", () => {
    const k = kit();
    const view = level(k);
    const rest = heights(view);
    expect(rest.length).toBeGreaterThan(5);
    const highest = (rumble: number): number => {
      let top = 0;
      for (let i = 0; i < 30; i += 1) {
        k.time.value += 1 / 60;
        view.setEruption(pose({ rumble }));
        heights(view).forEach((y, s) => {
          expect(y).toBeGreaterThanOrEqual((rest[s] ?? 0) - 1e-6);
          top = Math.max(top, y - (rest[s] ?? 0));
        });
      }
      return top;
    };
    expect(highest(0)).toBe(0);
    const low = highest(0.3);
    expect(low).toBeGreaterThan(0.03);
    expect(highest(1)).toBeGreaterThan(2 * low);
    view.setEruption(pose({}));
    expect(heights(view)).toEqual(rest);
  });

  it("leaves the stones lying with reduced motion, also when it is turned on in mid-hop", () => {
    const still = kit(true);
    const view = level(still);
    const rest = heights(view);
    still.time.value = 1.23;
    view.setEruption(pose({ rumble: 1 }));
    expect(heights(view)).toEqual(rest);
    still.setReducedMotion(false);
    view.setEruption(pose({ rumble: 1 }));
    expect(heights(view)).not.toEqual(rest);
    still.setReducedMotion(true);
    view.setEruption(pose({ rumble: 1 }));
    expect(heights(view)).toEqual(rest);
    // The glow still tells of it.
    expect(view.root.getObjectByName("cone-glow")?.scale.x).toBe(2);
  });
});
