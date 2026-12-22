import { Color, InstancedMesh, Matrix4, Vector3, type ShaderMaterial } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../kit";
import { LIGHT_POOL, createLightPools, firelight, type LightPool } from "./light-pool";

const kits: RendererKit[] = [];
const kit = (): RendererKit => {
  const k = createRendererKit();
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const LAMP: LightPool = { x: 2, z: 3, radius: 1.5, color: 0xffb068, strength: 0.5 };
const FLOOR = 0x242a44;

const meshesOf = (root: { children: readonly unknown[] }): InstancedMesh[] =>
  root.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh);

/** The light of pool `i`, as a share of its colour's red. */
const redOf = (mesh: InstancedMesh | undefined, i: number): number => {
  const c = new Color();
  mesh?.getColorAt(i, c);
  return c.r;
};

describe("createLightPools", () => {
  it("draws any number of pools in two calls, after everything solid and before the shadow discs", () => {
    const { root } = createLightPools(kit(), [LAMP, { ...LAMP, x: 5 }, { ...LAMP, x: 8 }], FLOOR);
    const meshes = meshesOf(root);
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) {
      const material = mesh.material as ShaderMaterial;
      expect(mesh.count).toBe(3);
      expect(mesh.renderOrder).toBeLessThan(-1);
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(false);
      expect(mesh.castShadow || mesh.receiveShadow).toBe(false);
      expect(mesh.userData["noOutline"]).toBe(true);
    }
  });

  it("lays each pool flat round its lamp, as wide as asked", () => {
    const { root } = createLightPools(kit(), [LAMP], FLOOR);
    const m = new Matrix4();
    for (const mesh of meshesOf(root)) {
      mesh.getMatrixAt(0, m);
      const middle = new Vector3().applyMatrix4(m);
      const rim = new Vector3(0, 1, 0).applyMatrix4(m);
      expect([middle.x, middle.z]).toEqual([2, 3]);
      expect(rim.y).toBeCloseTo(middle.y);
      expect(rim.distanceTo(middle)).toBeCloseTo(1.5);
    }
  });

  it("flickers a fire while it burns, eight per cent at most, and holds it when it goes out", () => {
    const k = kit();
    let lit = false;
    const { root } = createLightPools(k, [LAMP, { ...LAMP, burning: () => lit }], FLOOR);
    const [mesh] = meshesOf(root);
    const steady = redOf(mesh, 1);
    const array = mesh?.instanceColor?.array;
    k.update(0.05, null);
    expect(redOf(mesh, 1)).toBe(steady);
    lit = true;
    const seen = new Set<number>();
    for (let i = 0; i < 20; i += 1) {
      k.update(0.017, null);
      seen.add(redOf(mesh, 1));
      expect(Math.abs(redOf(mesh, 1) / steady - 1)).toBeLessThanOrEqual(0.08 + 1e-6);
      expect(redOf(mesh, 0)).toBe(steady);
    }
    expect(seen.size).toBeGreaterThan(10);
    expect(mesh?.instanceColor?.array).toBe(array);
    lit = false;
    k.update(0.017, null);
    expect(redOf(mesh, 1)).toBe(steady);
  });

  it("burns steadily under reduced motion", () => {
    const k = kit();
    const { root } = createLightPools(k, [{ ...LAMP, burning: () => true }], FLOOR);
    const [mesh] = meshesOf(root);
    const steady = redOf(mesh, 0);
    k.update(0.03, null);
    expect(redOf(mesh, 0)).not.toBe(steady);
    k.setReducedMotion(true);
    k.update(0.03, null);
    expect(redOf(mesh, 0)).toBe(steady);
  });

  it("leaves the extra pools out at low quality, whatever their order", () => {
    const k = kit();
    k.setQuality("low");
    const { root } = createLightPools(k, [{ ...LAMP, extra: true, x: 9 }, LAMP], FLOOR);
    const [mesh] = meshesOf(root);
    const m = new Matrix4();
    mesh?.getMatrixAt(0, m);
    expect(m.elements[12]).toBe(LAMP.x);
    expect(meshesOf(root).map((d) => d.count)).toEqual([1, 1]);
    k.setQuality("medium");
    expect(meshesOf(root).map((d) => d.count)).toEqual([2, 2]);
  });

  it("does nothing a frame for a fire it does not draw", () => {
    const k = kit();
    k.setQuality("low");
    const { root } = createLightPools(k, [{ ...LAMP, extra: true, burning: () => true }], FLOOR);
    const light = meshesOf(root)[0]?.instanceColor;
    const version = light?.version;
    k.update(0.03, null);
    expect(light?.version).toBe(version);
    k.setQuality("high");
    k.update(0.03, null);
    expect(light?.version).not.toBe(version);
  });

  it("stops with dispose, which the kit does too", () => {
    const k = kit();
    let asked = 0;
    const burning = () => (asked += 1) > 0;
    const pools = createLightPools(k, [{ ...LAMP, burning }], FLOOR);
    k.update(0.03, null);
    expect(asked).toBe(1);
    pools.dispose();
    pools.dispose();
    k.update(0.03, null);
    expect(asked).toBe(1);
  });
});

describe("firelight", () => {
  it("goes round six times a second about 1", () => {
    expect(LIGHT_POOL.flicker).toEqual({ hz: 6, depth: 0.08 });
    expect(firelight(0, 0)).toBe(1);
    expect(firelight(1 / 24, 0)).toBeCloseTo(1.08);
    expect(firelight(1 / 6, 0)).toBeCloseTo(1);
  });
});
