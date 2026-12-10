import { Matrix4, Mesh, OrthographicCamera, Quaternion, Vector3, type InstancedMesh } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../kit";
import { createOverlayLayer } from "./overlay-layer";
import { WARNING_CAPACITY } from "./warning";

const P = { x: 0, y: 0.7, z: 0 };

function camera(): OrthographicCamera {
  const c = new OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 200);
  c.position.set(0, 9, 7);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld(true);
  return c;
}

function setup() {
  const kit = createRendererKit();
  const layer = createOverlayLayer(kit);
  const warnings = layer.root.getObjectByName("overlay-warnings") as InstancedMesh;
  const stepTo = (seconds: number): void => {
    const cam = camera();
    const steps = Math.round(seconds * 60);
    for (let i = 0; i < steps; i += 1) kit.update(1 / 60, cam);
  };
  const decompose = (slot = 0) => {
    const m = new Matrix4();
    warnings.getMatrixAt(slot, m);
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    m.decompose(position, rotation, scale);
    // A zero scale is degenerate for decompose: read the length of the first column instead.
    scale.setScalar(new Vector3().fromArray(m.elements, 0).length());
    return { position, rotation, scale };
  };
  return { kit, layer, warnings, stepTo, decompose };
}

describe("OverlayLayer", () => {
  it("pops the warning badge in: scale 0 at the start, 1 after 0.3 s", () => {
    const { kit, layer, warnings, stepTo, decompose } = setup();
    layer.setWarning("x", P);
    expect(warnings.count).toBe(1);
    kit.update(0, camera());
    expect(decompose().scale.x).toBe(0);
    stepTo(0.12);
    expect(decompose().scale.x).toBeGreaterThan(1.1);
    stepTo(0.18);
    expect(decompose().scale.x).toBeCloseTo(1, 1);
    kit.dispose();
  });

  it("floats 0.42 above the point, bobbing by at most 0.04, facing the camera", () => {
    const { kit, layer, stepTo, decompose } = setup();
    layer.setWarning("x", P);
    const cam = camera();
    let lowest = Infinity;
    let highest = -Infinity;
    for (let i = 0; i < 90; i += 1) {
      kit.update(1 / 60, cam);
      const { position, rotation } = decompose();
      lowest = Math.min(lowest, position.y);
      highest = Math.max(highest, position.y);
      expect(rotation.angleTo(cam.quaternion)).toBeLessThan(1e-5);
    }
    expect(highest).toBeLessThanOrEqual(0.7 + 0.42 + 0.04 + 1e-6);
    expect(lowest).toBeGreaterThanOrEqual(0.7 + 0.42 - 0.04 - 1e-6);
    expect(highest - lowest).toBeGreaterThan(0.07);
    stepTo(0);
    kit.dispose();
  });

  it("keeps a badge's pop when it is set again, and ignores badges beyond the capacity", () => {
    const { kit, layer, warnings, stepTo } = setup();
    layer.setWarning("x", P);
    stepTo(0.5);
    layer.setWarning("x", { x: 1, y: 0.7, z: 0 });
    stepTo(1 / 60);
    expect(warnings.count).toBe(1);
    for (let i = 0; i < WARNING_CAPACITY + 5; i += 1) layer.setWarning(`w${i}`, P);
    expect(warnings.count).toBe(WARNING_CAPACITY);
    layer.setWarning("x", null);
    expect(warnings.count).toBe(WARNING_CAPACITY - 1);
    kit.dispose();
  });

  it("draws with two meshes however many rings and badges there are, and the badge is lit by nothing", () => {
    const { kit, layer, warnings } = setup();
    for (let i = 0; i < 40; i += 1) {
      layer.setRing(`r${i}`, P, { kind: "chop", progress: 0.5 });
      layer.setWarning(`w${i}`, P);
    }
    const meshes: Mesh[] = [];
    layer.root.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh);
    });
    expect(meshes).toHaveLength(2);
    expect(warnings.material).toBe(kit.materials.unlit);
    kit.dispose();
  });

  it("clear empties both pools and update tolerates a null camera", () => {
    const { kit, layer, warnings } = setup();
    layer.setRing("a", P, { kind: "wash", progress: 0.4 });
    layer.setWarning("a", P);
    layer.clear();
    expect(warnings.count).toBe(0);
    expect(() => kit.update(1 / 60, null)).not.toThrow();
    kit.dispose();
  });

  it("is un-tracked from the kit when disposed", () => {
    const { kit, layer } = setup();
    layer.dispose();
    expect(() => kit.update(1 / 60, camera())).not.toThrow();
    expect(() => kit.dispose()).not.toThrow();
  });
});
