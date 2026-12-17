import { BoxGeometry, Group, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { findWaterPlanes, isWaterPlane, markWaterPlane } from "./water-plane";

describe("water plane mark", () => {
  it("marks one mesh explicitly, not by name, and survives a clone", () => {
    const water = new Mesh(new BoxGeometry());
    const namesake = new Mesh(new BoxGeometry());
    namesake.name = "env-water";
    expect(isWaterPlane(water)).toBe(false);
    markWaterPlane(water);
    expect(isWaterPlane(water)).toBe(true);
    expect(isWaterPlane(namesake)).toBe(false);
    expect(isWaterPlane(water.clone())).toBe(true);
  });

  it("marks only the mesh itself: its children and parent stay unmarked", () => {
    const root = new Group();
    const water = new Mesh(new BoxGeometry());
    const child = new Mesh(new BoxGeometry());
    water.add(child);
    root.add(water);
    markWaterPlane(water);
    expect(isWaterPlane(root)).toBe(false);
    expect(isWaterPlane(child)).toBe(false);
    expect(findWaterPlanes(root)).toEqual([water]);
  });

  it("keeps the other metadata of the mesh", () => {
    const water = new Mesh(new BoxGeometry());
    water.userData["kc"] = { dynamic: true };
    markWaterPlane(water);
    expect(water.userData["kc"]).toEqual({ dynamic: true });
  });
});
