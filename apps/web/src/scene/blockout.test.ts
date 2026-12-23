import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { Color, InstancedMesh, MeshStandardMaterial, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { MAP_COLORS } from "../ui/theme";
import { buildBlockoutLevel, disposeObjectTree } from "./blockout";

const starter = loadLevel(getLevel("starter-kitchen"), 2);

function mesh(root: Object3D, name: string): InstancedMesh {
  const found = root.getObjectByName(name);
  if (!(found instanceof InstancedMesh)) throw new Error(`no instanced mesh ${name}`);
  return found;
}

function colourOf(m: InstancedMesh): string {
  const mat = m.material;
  if (!(mat instanceof MeshStandardMaterial)) throw new Error("unexpected material");
  return mat.color.getHexString();
}

describe("buildBlockoutLevel", () => {
  it("draws one floor instance per floor tile, station tiles included", () => {
    const root = buildBlockoutLevel(starter);
    const floorTiles = starter.tiles.filter((t) => t === "floor").length;
    const stationTiles = starter.stationIdAt.filter((id) => id !== 0).length;
    // Station and spawn tiles are "floor" in the runtime, so the floor count already covers them.
    expect(stationTiles).toBe(starter.stations.length);
    expect(mesh(root, "floor").count).toBe(floorTiles);
    expect(floorTiles).toBe(12 * 8);
    disposeObjectTree(root);
  });

  it("draws one wall instance per # tile", () => {
    const root = buildBlockoutLevel(starter);
    const hashes = getLevel("starter-kitchen")
      .grid.join("")
      .split("")
      .filter((c) => c === "#").length;
    expect(mesh(root, "walls").count).toBe(hashes);
    disposeObjectTree(root);
  });

  it("draws one box per station, one mesh per station type, in the map colours", () => {
    const root = buildBlockoutLevel(starter);
    const types = new Set(starter.stations.map((s) => s.type));
    let total = 0;
    for (const type of types) {
      const m = mesh(root, `station:${type}`);
      expect(m.count).toBe(starter.stations.filter((s) => s.type === type).length);
      expect(colourOf(m)).toBe(new Color(MAP_COLORS[type]).getHexString());
      total += m.count;
    }
    expect(total).toBe(starter.stations.length);
    expect(colourOf(mesh(root, "floor"))).toBe(new Color(MAP_COLORS.floor).getHexString());
    expect(colourOf(mesh(root, "walls"))).toBe(new Color(MAP_COLORS.wall).getHexString());
    disposeObjectTree(root);
  });

  it("adds no water or gangplank mesh to a kitchen without them", () => {
    const root = buildBlockoutLevel(starter);
    expect(root.getObjectByName("water")).toBeUndefined();
    expect(root.getObjectByName("gangplank")).toBeUndefined();
    disposeObjectTree(root);
  });

  it("draws water and gangplank tiles where a level has them", () => {
    const level = loadLevel(getLevel("floating-restaurant"), 4);
    const root = buildBlockoutLevel(level);
    expect(mesh(root, "water").count).toBe(level.tiles.filter((t) => t === "water").length);
    expect(mesh(root, "gangplank").count).toBe(level.tiles.filter((t) => t === "gangplank").length);
    for (const name of ["road", "gates", "turning-planks"]) {
      expect(root.getObjectByName(name), name).toBeUndefined();
    }
    disposeObjectTree(root);
  });

  it("draws roads, gates and turning planks where a level has them", () => {
    const tiles = [...starter.tiles];
    tiles.splice(0, 6, "gate", "road", "road", "plank", "plank", "plank");
    const root = buildBlockoutLevel({ ...starter, tiles });
    expect(["gates", "road", "turning-planks"].map((name) => mesh(root, name).count)).toEqual([
      1, 2, 3,
    ]);
    expect(colourOf(mesh(root, "road"))).toBe(new Color(MAP_COLORS.road).getHexString());
    disposeObjectTree(root);
  });
});
