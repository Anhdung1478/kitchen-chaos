import { Matrix4, Mesh, OrthographicCamera, Quaternion, Vector3, type InstancedMesh } from "three";
import { describe, expect, it, vi } from "vitest";
import { hostConsole } from "../host-console";
import { createRendererKit } from "../kit";
import { instancedMaterial } from "../materials";
import { createOverlayLayer } from "./overlay-layer";
import { RING_CAPACITY, RING_RADIUS } from "./rings";
import {
  WARNING_CAPACITY,
  WARNING_RADIUS,
  WARNING_RENDER_ORDER,
  WARNING_RING_OFFSET,
  warningScale,
} from "./warning";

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
    const warn = vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    for (let i = 0; i < WARNING_CAPACITY + 5; i += 1) layer.setWarning(`w${i}`, P);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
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
    expect(warnings.material).toBe(instancedMaterial(kit.materials, kit.materials.unlit));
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

  it("reports counts and capacities", () => {
    const { kit, layer } = setup();
    expect(layer.capacity).toEqual({ rings: RING_CAPACITY, warnings: WARNING_CAPACITY });
    layer.setRing("a", P, { kind: "chop", progress: 0.1 });
    layer.setWarning("a", P);
    layer.setWarning("b", P);
    expect(layer.count).toEqual({ rings: 1, warnings: 2 });
    kit.dispose();
  });

  it("lifts a badge clear of the ring of the same id, along the camera's up, at every bob phase", () => {
    const { kit, layer, decompose } = setup();
    const cam = camera();
    const up = new Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    layer.setRing("x", P, { kind: "burn", progress: 0.5 });
    layer.setWarning("x", P);
    let nearest = Infinity;
    for (let i = 0; i < 120; i += 1) {
      kit.update(1 / 60, cam);
      const delta = decompose().position.sub(new Vector3(P.x, P.y, P.z));
      expect(
        delta
          .clone()
          .sub(up.clone().multiplyScalar(delta.dot(up)))
          .length(),
      ).toBeLessThan(1e-5);
      nearest = Math.min(nearest, delta.dot(up));
    }
    expect(nearest).toBeGreaterThanOrEqual(RING_RADIUS + WARNING_RADIUS + 0.03 - 1e-6);
    expect(WARNING_RING_OFFSET).toBeGreaterThan(RING_RADIUS + WARNING_RADIUS);
    // Removing the ring puts the badge back on its own lift.
    layer.setRing("x", null);
    kit.update(1 / 60, cam);
    expect(decompose().position.y).toBeCloseTo(P.y + 0.42, 1);
    kit.dispose();
  });

  it("draws the badge after the rings", () => {
    const { kit, layer, warnings } = setup();
    const rings = layer.root.getObjectByName("overlay-rings");
    expect(WARNING_RENDER_ORDER).toBeGreaterThan(rings?.renderOrder ?? Infinity);
    expect(warnings.renderOrder).toBe(WARNING_RENDER_ORDER);
    kit.dispose();
  });

  it("keeps the pop-in exact after hours of play", () => {
    const { kit, layer, warnings } = setup();
    kit.time.value = 3 * 3600 + 0.123;
    layer.setWarning("x", P);
    const cam = camera();
    kit.update(0.06, cam);
    const m = new Matrix4();
    warnings.getMatrixAt(0, m);
    const scale = new Vector3().fromArray(m.elements, 0).length();
    expect(scale).toBeCloseTo(warningScale(0.06), 4);
    kit.dispose();
  });
});
