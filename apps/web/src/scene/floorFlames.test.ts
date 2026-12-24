import { createFxSystem, createRendererKit, type FxLoopHandle } from "@kc/game-renderer";
import { InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { flameIntensity, FloorFlames, FULL_FLAMES } from "./floorFlames";

const WIDTH = 17;

interface FakeLoop {
  at: { x: number; y: number; z: number };
  handle: { setIntensity: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };
}
function setUp() {
  const loops: FakeLoop[] = [];
  const fx = {
    loop: vi.fn((kind: string, at: { x: number; y: number; z: number }) => {
      expect(kind).toBe("flames");
      const handle = { setIntensity: vi.fn(), stop: vi.fn() };
      loops.push({ at: { ...at }, handle });
      return handle as unknown as FxLoopHandle;
    }),
  };
  const stations = { fires: 0, setFlames: vi.fn() };
  return { fx, loops, stations, flames: new FloorFlames(fx as never, WIDTH, stations) };
}
const tiles = (n: number) => Array.from({ length: n }, (_, i) => ({ x: 1 + (i % 15), y: i % 9 }));

describe("FloorFlames", () => {
  it("lights one loop over the middle of each burning tile, once, and stops it when the fire ends", () => {
    const { flames, loops, fx } = setUp();
    const a = { x: 3, y: 2 };
    const b = { x: 6, y: 5 };
    flames.update([a]);
    flames.update([a, b]);
    flames.update([{ ...b }, { ...a }]); // other objects, another order: the same tiles
    expect(fx.loop).toHaveBeenCalledTimes(2);
    expect(loops.map((l) => l.at)).toEqual([
      { x: 3.5, y: 0.1, z: 2.5 },
      { x: 6.5, y: 0.1, z: 5.5 },
    ]);
    flames.update([b]);
    expect(loops[0]?.handle.stop).toHaveBeenCalledTimes(1);
    expect(loops[1]?.handle.stop).not.toHaveBeenCalled();
    flames.update([a, b]); // it burns again
    expect(fx.loop).toHaveBeenCalledTimes(3);
  });

  it("stops everything once when it goes", () => {
    const { flames, loops } = setUp();
    flames.update(tiles(3));
    flames.dispose();
    flames.dispose();
    for (const l of loops) expect(l.handle.stop).toHaveBeenCalledTimes(1);
  });

  it("lets up to 8 fires smoke and spark at full strength and shares that strength among more, stations included", () => {
    expect([1, 8, 10, 16, 40].map(flameIntensity)).toEqual([1, 1, 0.8, 0.5, 0.2]);
    const { flames, loops, stations } = setUp();
    stations.fires = 2;
    flames.update(tiles(6));
    for (const l of loops) expect(l.handle.setIntensity).not.toHaveBeenCalled();
    expect(stations.setFlames).not.toHaveBeenCalled();
    flames.update(tiles(8));
    for (const l of loops) expect(l.handle.setIntensity).toHaveBeenLastCalledWith(0.8);
    expect(stations.setFlames).toHaveBeenLastCalledWith(0.8);
    flames.update(tiles(8)); // nothing changed
    expect(stations.setFlames).toHaveBeenCalledTimes(1);
    flames.update(tiles(1));
    expect(loops[0]?.handle.setIntensity).toHaveBeenLastCalledWith(1);
    expect(stations.setFlames).toHaveBeenLastCalledWith(1);
  });

  it("leaves every one of 40 fires with flames of the real effects, at High", () => {
    const kit = createRendererKit({ quality: "high" });
    const scene = new Scene();
    const fx = createFxSystem(kit);
    scene.add(fx.root);
    const flames = new FloorFlames(fx, WIDTH, { fires: 0, setFlames: () => undefined });
    const fires = Array.from({ length: 40 }, (_, i) => ({ x: i % 10, y: Math.floor(i / 10) }));
    flames.update(fires);
    const mesh = fx.root.getObjectByName("fx-flame");
    if (!(mesh instanceof InstancedMesh)) throw new Error("no flames");
    const matrix = new Matrix4();
    const at = new Vector3();
    let empty = 0;
    const FRAMES = 240;
    for (let f = 0; f < FRAMES + 60; f++) {
      kit.update(1 / 60, null);
      if (f < 60) continue;
      const lit = new Set<string>();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        if (matrix.getMaxScaleOnAxis() < 0.01) continue;
        at.setFromMatrixPosition(matrix);
        lit.add(`${Math.floor(at.x)},${Math.floor(at.z)}`);
      }
      empty += fires.length - lit.size;
    }
    expect(empty / (FRAMES * fires.length)).toBeLessThan(0.02);
    expect(FULL_FLAMES).toBe(8);
    flames.dispose();
    fx.dispose();
    kit.dispose();
  });
});
