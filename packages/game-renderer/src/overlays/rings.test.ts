import {
  Matrix4,
  ShaderChunk,
  OrthographicCamera,
  Quaternion,
  Scene,
  Vector3,
  type InstancedMesh,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { hostConsole } from "../host-console";
import { createRendererKit } from "../kit";
import { PALETTE, SLOT_COLOR_HEX } from "../style/palette";
import { createOverlayLayer } from "./overlay-layer";
import {
  RING_CAPACITY,
  RING_COLORS,
  RING_FLASH_HZ,
  RING_FRAGMENT,
  RING_SIZE,
  RING_VERTEX,
  ringFlashWhite,
} from "./rings";

const P = { x: 1, y: 0.7, z: 2 };

function setup() {
  const kit = createRendererKit();
  const layer = createOverlayLayer(kit);
  const find = (name: string): InstancedMesh => {
    const mesh = layer.root.getObjectByName(name);
    if (mesh === undefined) throw new Error(`no ${name}`);
    return mesh as InstancedMesh;
  };
  const rings = find("overlay-rings");
  const attr = (name: string): Float32Array => {
    const a = rings.geometry.getAttribute(name);
    return a.array as Float32Array;
  };
  return { kit, layer, rings, attr };
}

function gameCamera(): OrthographicCamera {
  const camera = new OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 200);
  camera.position.set(0, 9, 7);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

describe("rings", () => {
  it("writes the progress of a ring", () => {
    const { kit, layer, rings, attr } = setup();
    layer.setRing("a", P, { kind: "chop", progress: 0.5 });
    expect(rings.count).toBe(1);
    expect(attr("aProgress")[0]).toBe(0.5);
    kit.dispose();
  });

  it("moves the last ring into a freed slot", () => {
    const { kit, layer, rings, attr } = setup();
    layer.setRing("a", P, { kind: "chop", progress: 0.2 });
    layer.setRing("b", P, { kind: "cook", progress: 0.9 });
    layer.setRing("a", null);
    expect(rings.count).toBe(1);
    expect(attr("aProgress")[0]).toBeCloseTo(0.9);
    layer.setRing("b", P, { kind: "cook", progress: 0.95 });
    expect(attr("aProgress")[0]).toBeCloseTo(0.95);
    layer.setRing("b", null);
    expect(rings.count).toBe(0);
    kit.dispose();
  });

  it("sets flash for the burn kind only, and the colours by kind", () => {
    const { kit, layer, attr } = setup();
    layer.setRing("a", P, { kind: "burn", progress: 0.3 });
    layer.setRing("b", P, { kind: "wash", progress: 0.3 });
    expect(attr("aFlash")[0]).toBe(1);
    expect(attr("aFlash")[1]).toBe(0);
    expect(RING_COLORS.cook).toBe(SLOT_COLOR_HEX.sun);
    expect(RING_COLORS.wash).toBe(SLOT_COLOR_HEX.sky);
    expect(RING_COLORS.burn).toBe(PALETTE.warning);
    expect(RING_COLORS.chop).toBeGreaterThan(0x45a34a);
    kit.dispose();
  });

  it("clamps progress to 0..1", () => {
    const { kit, layer, attr } = setup();
    layer.setRing("a", P, { kind: "cook", progress: 4 });
    layer.setRing("b", P, { kind: "cook", progress: -1 });
    expect([attr("aProgress")[0], attr("aProgress")[1]]).toEqual([1, 0]);
    kit.dispose();
  });

  it("holds 64 rings and ignores the 65th without throwing", () => {
    const { kit, layer, rings, attr } = setup();
    for (let i = 0; i < RING_CAPACITY; i += 1) {
      layer.setRing(`r${i}`, P, { kind: "cook", progress: i / 100 });
    }
    expect(rings.count).toBe(RING_CAPACITY);
    const warn = vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    expect(() => layer.setRing("extra", P, { kind: "cook", progress: 1 })).not.toThrow();
    layer.setRing("extra2", P, { kind: "cook", progress: 1 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("64");
    warn.mockRestore();
    expect(rings.count).toBe(RING_CAPACITY);
    // An existing ring still updates when the pool is full.
    layer.setRing("r3", P, { kind: "cook", progress: 0.99 });
    expect(attr("aProgress")[3]).toBeCloseTo(0.99);
    // A slot freed makes room again.
    layer.setRing("r0", null);
    layer.setRing("extra", P, { kind: "cook", progress: 1 });
    expect(rings.count).toBe(RING_CAPACITY);
    kit.dispose();
  });

  it("faces the camera at the ring size, at the given position", () => {
    const { kit, layer, rings } = setup();
    const camera = gameCamera();
    layer.setRing("a", P, { kind: "cook", progress: 0.5 });
    kit.update(1 / 60, camera);
    const m = new Matrix4();
    rings.getMatrixAt(0, m);
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    m.decompose(position, rotation, scale);
    expect(rotation.angleTo(camera.quaternion)).toBeLessThan(1e-5);
    expect(position.distanceTo(new Vector3(P.x, P.y, P.z))).toBeLessThan(1e-6);
    expect(scale.x).toBeCloseTo(RING_SIZE);
    kit.dispose();
  });

  it("draws with one InstancedMesh and keeps its buffers when updating", () => {
    const { kit, layer, rings } = setup();
    const camera = gameCamera();
    for (let i = 0; i < 20; i += 1) layer.setRing(`r${i}`, P, { kind: "chop", progress: 0.1 });
    const matrices = rings.instanceMatrix.array;
    const progress = rings.geometry.getAttribute("aProgress").array;
    for (let i = 0; i < 100; i += 1) kit.update(1 / 60, camera);
    expect(rings.instanceMatrix.array).toBe(matrices);
    expect(rings.geometry.getAttribute("aProgress").array).toBe(progress);
    kit.dispose();
  });

  it("creates no material after the first use and frees everything on dispose", () => {
    const kit = createRendererKit();
    const scene = new Scene();
    const camera = gameCamera();
    const first = createOverlayLayer(kit);
    first.setRing("a", P, { kind: "cook", progress: 1 });
    first.dispose();
    const before = kit.materials.stats().created;
    const geometries = kit.geometries.stats().entries;
    for (let i = 0; i < 30; i += 1) {
      const layer = createOverlayLayer(kit);
      scene.add(layer.root);
      layer.setRing("a", P, { kind: "burn", progress: 0.5 });
      layer.setWarning("a", P);
      kit.update(1 / 60, camera);
      layer.dispose();
    }
    expect(scene.children.length).toBe(0);
    expect(kit.materials.stats().created).toBe(before);
    expect(kit.geometries.stats().entries).toBe(geometries);
    kit.dispose();
  });

  it("uploads the matrices only when a ring or the camera changed, and only the live part", () => {
    const { kit, layer, rings } = setup();
    const camera = gameCamera();
    for (let i = 0; i < 3; i += 1) layer.setRing(`r${i}`, P, { kind: "cook", progress: 0.5 });
    kit.update(1 / 60, camera);
    const version = rings.instanceMatrix.version;
    expect(rings.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 3 * 16 }]);
    kit.update(1 / 60, camera);
    kit.update(1 / 60, camera);
    expect(rings.instanceMatrix.version).toBe(version);
    layer.setRing("r1", { x: 5, y: 1, z: 1 }, { kind: "cook", progress: 0.6 });
    kit.update(1 / 60, camera);
    expect(rings.instanceMatrix.version).toBe(version + 1);
    camera.position.x += 1;
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    kit.update(1 / 60, camera);
    expect(rings.instanceMatrix.version).toBe(version + 2);
    kit.dispose();
  });

  it("flashes white at 4 Hz and includes only chunks Three has", () => {
    expect(RING_FLASH_HZ).toBe(4);
    expect(ringFlashWhite(0)).toBe(false);
    expect(ringFlashWhite(0.125)).toBe(true);
    expect(ringFlashWhite(0.25)).toBe(false);
    expect(ringFlashWhite(0.375)).toBe(true);
    expect(RING_FRAGMENT).toContain("fract(uTime * 4.0) >= 0.5");
    for (const source of [RING_VERTEX, RING_FRAGMENT]) {
      for (const match of source.matchAll(/#include <(\w+)>/g)) {
        expect(Object.keys(ShaderChunk), match[1]).toContain(match[1]);
      }
    }
  });
});
