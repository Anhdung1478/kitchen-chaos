import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Points,
  Vector3,
  type OrthographicCamera,
} from "three";
import { describe, expect, it } from "vitest";
import { CHEF_IDS } from "../keys";
import { createRendererKit } from "../kit";
import { CAMERA_ELEVATION_DEG } from "./camera";
import { createIconStage } from "./icon-stage";

function boxMesh(size: number, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(new BoxGeometry(size, size, size), new MeshBasicMaterial());
  mesh.position.set(x, y, z);
  return mesh;
}

describe("createIconStage", () => {
  it("projects every corner of a 0.5 box into NDC and keeps the padding", () => {
    const kit = createRendererKit();
    const stage = createIconStage(kit, "night-market");
    const mesh = boxMesh(0.5, 1, 0.25, -2);
    stage.frame(mesh);
    stage.camera.updateMatrixWorld(true);
    let maxAbs = 0;
    for (const x of [0.75, 1.25])
      for (const y of [0, 0.5])
        for (const z of [-2.25, -1.75]) {
          const p = new Vector3(x, y, z).project(stage.camera);
          maxAbs = Math.max(maxAbs, Math.abs(p.x), Math.abs(p.y));
          expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
        }
    // padding 0.08 of the longest side per side leaves the content short of the edge.
    expect(maxAbs).toBeLessThan(1);
    expect(maxAbs).toBeGreaterThan(0.7);
    expect(stage.camera.right - stage.camera.left).toBeCloseTo(
      stage.camera.top - stage.camera.bottom,
      9,
    );
    kit.dispose();
  });

  /** Elevation of the camera above the horizon, in degrees. */
  const elevation = (camera: OrthographicCamera): number =>
    (Math.asin(-camera.getWorldDirection(new Vector3()).y) * 180) / Math.PI;

  it("frames chefs with the portrait camera and everything else with the game camera, also alternating", () => {
    const kit = createRendererKit();
    const stage = createIconStage(kit);
    const chef = kit.registry.createSync("chef:tomato");
    const dish = kit.registry.createSync("dish:ramen");
    const seen: { angle: number; extent: number }[] = [];
    for (const object of [chef, dish, chef, dish]) {
      stage.frame(object);
      seen.push({ angle: elevation(stage.camera), extent: stage.camera.top });
    }
    expect(seen[0]?.angle).toBeGreaterThan(10);
    expect(seen[0]?.angle).toBeLessThan(30);
    expect(seen[1]?.angle).toBeCloseTo(CAMERA_ELEVATION_DEG, 6);
    expect(seen[2]).toEqual(seen[0]);
    expect(seen[3]).toEqual(seen[1]);
    kit.dispose();
  });

  it("fills a chef's portrait: centred on the picture, the whole chef inside, only the padding spare", () => {
    const kit = createRendererKit();
    const stage = createIconStage(kit);
    for (const id of CHEF_IDS) {
      const chef = kit.registry.createSync(`chef:${id}`);
      stage.frame(chef);
      const box = new Box3().setFromObject(chef);
      const seen = new Box3();
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z])
            seen.expandByPoint(new Vector3(x, y, z).project(stage.camera));
      expect(seen.min.y + seen.max.y, id).toBeCloseTo(0, 6);
      expect(seen.min.x + seen.max.x, id).toBeCloseTo(0, 6);
      expect(Math.max(seen.max.x, seen.max.y), id).toBeCloseTo(1 / 1.08, 6);
    }
    kit.dispose();
  });

  it("swaps the framed object without disposing it", () => {
    const kit = createRendererKit();
    const stage = createIconStage(kit);
    const first = boxMesh(1);
    const second = boxMesh(0.4);
    const dispose = { called: 0 };
    first.geometry.addEventListener("dispose", () => (dispose.called += 1));
    stage.frame(first);
    stage.frame(second);
    expect(first.parent).toBeNull();
    expect(second.parent).toBe(stage.scene);
    expect(dispose.called).toBe(0);
    stage.frame(second);
    expect(stage.scene.children.filter((c) => c === second)).toHaveLength(1);
    kit.dispose();
  });

  it("has a lighting rig without shadows, even at high quality and after a quality change", () => {
    const kit = createRendererKit({ quality: "high" });
    const stage = createIconStage(kit);
    const lights = stage.scene.children[0]?.children ?? [];
    const key = lights.find((c) => "castShadow" in c && "target" in c);
    expect(key).toBeDefined();
    expect((key as { castShadow: boolean }).castShadow).toBe(false);
    kit.setQuality("medium");
    expect((key as { castShadow: boolean }).castShadow).toBe(false);
    expect(stage.scene.background).not.toBeNull();
    kit.dispose();
  });

  it("releases its rig with the kit and refuses to be created afterwards", () => {
    const kit = createRendererKit();
    const stage = createIconStage(kit);
    const mesh = boxMesh(1);
    stage.frame(mesh);
    kit.dispose();
    expect(mesh.parent).toBeNull();
    expect(stage.scene.children).toHaveLength(0);
    expect(() => stage.dispose()).not.toThrow();
    expect(() => createIconStage(kit)).toThrow();
  });

  it("stays finite for a point-like object and a zero-size mesh at padding 0", () => {
    const kit = createRendererKit();
    const stage = createIconStage(kit);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
    const objects = [new Points(geometry), boxMesh(0)];
    for (const object of objects) {
      object.position.set(1, 2, 3);
      for (const padding of [0, 0.08]) {
        stage.frame(object, padding);
        stage.camera.updateMatrixWorld(true);
        expect(stage.camera.projectionMatrix.toArray().every(Number.isFinite)).toBe(true);
        const p = new Vector3(1, 2, 3).project(stage.camera);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
      }
    }
    kit.dispose();
  });

  it("has no fog, also for themes whose lighting rig has fog", () => {
    const kit = createRendererKit();
    for (const theme of ["night-market", "floating-restaurant"] as const) {
      const stage = createIconStage(kit, theme);
      expect(stage.scene.fog).toBeNull();
    }
    kit.dispose();
  });
});
