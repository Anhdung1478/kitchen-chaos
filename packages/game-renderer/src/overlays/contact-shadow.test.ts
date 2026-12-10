import { describe, expect, it } from "vitest";
import { createRendererKit } from "../kit";
import { CONTACT_SHADOW_LAYERS, contactShadowBucket, createContactShadow } from "./contact-shadow";

describe("createContactShadow", () => {
  it("shares one geometry per radius bucket", () => {
    const kit = createRendererKit();
    const a = createContactShadow(kit, 0.3);
    const b = createContactShadow(kit, 0.3);
    const c = createContactShadow(kit, 0.31);
    const d = createContactShadow(kit, 0.4);
    expect(a.geometry).toBe(b.geometry);
    expect(a.geometry).toBe(c.geometry);
    expect(a.geometry).not.toBe(d.geometry);
    expect(contactShadowBucket(0.31)).toBeCloseTo(0.3);
    kit.dispose();
  });

  it("lies flat just above the floor, behind everything and casts nothing", () => {
    const kit = createRendererKit();
    const mesh = createContactShadow(kit, 0.3);
    expect(mesh.rotation.x).toBeCloseTo(-Math.PI / 2);
    expect(mesh.position.y).toBe(0.003);
    expect(mesh.renderOrder).toBe(-1);
    expect(mesh.castShadow).toBe(false);
    expect(mesh.material).toBe(kit.materials.shadowBlob);
    kit.dispose();
  });

  it("covers its bucket radius and a tiny radius still gives a disc", () => {
    const kit = createRendererKit();
    const mesh = createContactShadow(kit, 0.3);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox?.max.x).toBeCloseTo(0.3);
    expect(createContactShadow(kit, 0).geometry.getAttribute("position").count).toBeGreaterThan(0);
    kit.dispose();
  });

  it("makes no material or geometry beyond the first of a bucket", () => {
    const kit = createRendererKit();
    createContactShadow(kit, 0.3);
    const materials = kit.materials.stats().created;
    const geometries = kit.geometries.stats().entries;
    for (let i = 0; i < 20; i += 1) createContactShadow(kit, 0.3);
    expect(kit.materials.stats().created).toBe(materials);
    expect(kit.geometries.stats().entries).toBe(geometries);
    kit.dispose();
  });

  it("is the documented stack of discs and is marked for the highlight to skip", () => {
    const kit = createRendererKit();
    const mesh = createContactShadow(kit, 0.3);
    expect(CONTACT_SHADOW_LAYERS).toEqual([1, 0.7, 0.4]);
    // 28 triangles of 3 vertices per disc, not indexed.
    expect(mesh.geometry.getAttribute("position").count).toBe(
      CONTACT_SHADOW_LAYERS.length * 28 * 3,
    );
    expect(mesh.userData["noOutline"]).toBe(true);
    kit.dispose();
  });
});
