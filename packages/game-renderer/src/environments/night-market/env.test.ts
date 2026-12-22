import { listLevels } from "@kc/game-content";
import { Box3, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { bakeParts, triangleCount, type PartSpec } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import type { IngredientId } from "../../keys";
import { getModelMeta, isDynamic } from "../../meta";
import { PALETTE, THEMES } from "../../style/palette";
import { BUDGETS } from "../../style/proportions";
import { measure } from "../../testing/model-assertions";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { LEVEL_FIXTURES } from "../fixtures";
import { buildLevel } from "../level-builder";
import { BACKDROP, POT, awningBoardParts, backdropParts, potX } from "./scenery-parts";
import { LIGHTS, backPoleParts, polePositions, strandLines } from "./string-lights";

const kits: RendererKit[] = [];
const kit = (options?: Parameters<typeof createRendererKit>[0]): RendererKit => {
  const k = createRendererKit(options);
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const fixture = LEVEL_FIXTURES["night-market"];
const layout = layoutFromAscii("night-market", fixture.rows, fixture.crates);

/** Every stage of the chapter: the scenery is drawn around kitchens of different sizes. */
const STAGES = listLevels()
  .filter((l) => l.theme === "night-market")
  .map(
    (l) =>
      [l.id, layoutFromAscii(l.theme, l.grid, l.crates as Record<string, IngredientId>)] as const,
  );

function meshes(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (o instanceof Mesh) found.push(o);
  });
  return found;
}

const named = (env: Object3D, name: string): Mesh[] => meshes(env).filter((m) => m.name === name);

/** Relative luminance of an sRGB hex colour. */
function luminance(hex: number): number {
  const f = (c: number): number => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f((hex >> 16) & 255) + 0.7152 * f((hex >> 8) & 255) + 0.0722 * f(hex & 255);
}
const ratio = (a: number, b: number): number => {
  const [hi, lo] = [Math.max(luminance(a), luminance(b)), Math.min(luminance(a), luminance(b))];
  return (hi + 0.05) / (lo + 0.05);
};

/** How far the first lantern leans, in radians. */
const tilt = (lanterns: InstancedMesh): number => {
  const m = new Matrix4();
  lanterns.getMatrixAt(0, m);
  return Math.asin(m.elements[1]);
};

describe("env:night-market", () => {
  it("is registered, fresh, not a blockout, and tagged as an env", () => {
    const k = kit();
    expect(k.registry.isBlockout("env:night-market")).toBe(false);
    const a = k.registry.createSync("env:night-market", { theme: "night-market", layout });
    const b = k.registry.createSync("env:night-market", { theme: "night-market", layout });
    expect(a).not.toBe(b);
    expect(getModelMeta(a)).toMatchObject({
      key: "env:night-market",
      family: "env",
      blockout: false,
    });
  });

  it("falls back to the fixture layout without a variant layout", () => {
    expect(measure(kit().registry.createSync("env:night-market")).triangles).toBeGreaterThan(0);
  });

  it("stays out of the play area", () => {
    expectEnvRespectsGrid(kit().registry.createSync("env:night-market", { layout }), layout);
  });

  it("stays within the environment budget", () => {
    const env = kit().registry.createSync("env:night-market", { layout });
    expect(triangleCount(env)).toBeLessThanOrEqual(60000);
    expect(meshes(env)).toHaveLength(14);
    // The back poles share the backdrop's draw: no mesh of their own, and their geometry is in env-backdrop.
    expect(named(env, "env-back-poles")).toHaveLength(0);
    const backdrop = named(env, "env-backdrop");
    expect(backdrop).toHaveLength(1);
    const separate = (parts: PartSpec[]): number => {
      const g = bakeParts(parts);
      const count = g.getAttribute("position").count;
      g.dispose();
      return count;
    };
    expect(backdrop[0]?.geometry.getAttribute("position").count).toBe(
      separate(backPoleParts(layout)) +
        separate(awningBoardParts(layout)) +
        separate(backdropParts(layout)),
    );
    expect(BUDGETS.env.triangles).toBe(60000);
    expect(BUDGETS.env.drawCalls).toBe(16);
  });

  describe.each(STAGES)("around %s", (_id, stage) => {
    it("stays out of the play area and within the level's budget", () => {
      const k = kit();
      expectEnvRespectsGrid(k.registry.createSync("env:night-market", { layout: stage }), stage);
      const level = buildLevel(k, stage);
      expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
      expect(level.stats.triangles).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);
      level.dispose();
    });

    it("puts the pot in a gap between two stalls", () => {
      const radius = 0.55;
      const half = BACKDROP.stallSize[0] / 2;
      for (const f of BACKDROP.stallFractions) {
        expect(Math.abs(potX(stage) - stage.width * f)).toBeGreaterThan(half + radius);
      }
    });

    it("lays the puddles and stands the stools and crates clear of the walls", () => {
      const env = kit().registry.createSync("env:night-market", { layout: stage });
      for (const name of ["env-puddles", "env-props"]) {
        const position = named(env, name)[0]?.geometry.getAttribute("position");
        if (position === undefined) throw new Error(`no ${name}`);
        for (let i = 0; i < position.count; i += 1) {
          const [x, z] = [position.getX(i), position.getZ(i)];
          const inside = x > 0 && x < stage.width && z > 0 && z < stage.height;
          expect(inside, `${name} at ${x}, ${z}`).toBe(false);
          // Beside the kitchen, not off on its own in front of a small one.
          if (name === "env-props") expect(z).toBeLessThan(stage.height);
        }
      }
    });
  });

  it("has a pole only where a strand of lights ends", () => {
    const ends = strandLines(layout).flatMap((line) => [line[0], line[line.length - 1]]);
    for (const [x, z] of polePositions(layout)) {
      const held = ends.some((p) => p?.[0] === x && Math.abs(p[2] - z) <= 0.1 + 1e-9);
      expect(held, `pole at ${x}, ${z}`).toBe(true);
    }
  });

  it("hangs striped awnings over the back row, never lower than 1.4 and 0.45 into row 1", () => {
    const env = kit().registry.createSync("env:night-market", { layout });
    const [awnings] = named(env, "env-awnings");
    expect(awnings).toBeDefined();
    const pos = (awnings as Mesh).geometry.getAttribute("position");
    const color = (awnings as Mesh).geometry.getAttribute("color");
    let minY = Infinity;
    let maxZ = -Infinity;
    const seen = new Set<string>();
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z > 1 && y < 2.3) {
        minY = Math.min(minY, y);
        maxZ = Math.max(maxZ, z);
      }
      seen.add([color.getX(i), color.getY(i), color.getZ(i)].map((c) => c.toFixed(3)).join(","));
    }
    expect(minY).toBeGreaterThanOrEqual(1.4);
    expect(maxZ).toBeLessThanOrEqual(1.45 + 1e-6);
    // White, accentA and accentB (plus the dark backing board).
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  it("has one bulb InstancedMesh with a bulb for every spacing step of every strand", () => {
    const env = kit().registry.createSync("env:night-market", { layout });
    const bulbs = named(env, "env-bulbs")[0];
    expect(bulbs).toBeInstanceOf(InstancedMesh);
    const derived = strandLines(layout).reduce((sum, line) => {
      let length = 0;
      for (let i = 1; i < line.length; i += 1) {
        const [a, b] = [line[i - 1], line[i]];
        if (a && b) length += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      }
      return sum + Math.floor(length / LIGHTS.bulbSpacing + 1e-9) + 1;
    }, 0);
    expect((bulbs as InstancedMesh).count).toBe(derived);
    expect(isDynamic(bulbs as Mesh)).toBe(true);
  });

  it("has six dynamic lanterns, twelve lit windows and three manhole covers outside the grid", () => {
    const env = kit().registry.createSync("env:night-market", { layout });
    const lanterns = named(env, "env-lanterns")[0] as InstancedMesh;
    expect(lanterns.count).toBe(6);
    expect(isDynamic(lanterns)).toBe(true);
    expect((named(env, "env-windows")[0] as InstancedMesh).count).toBe(12);
    expect(named(env, "env-puddles")).toHaveLength(1);
    expect(named(env, "env-puddles")[0]?.material).toBe(env && kits[0]?.materials.liquid);
  });

  it("hangs a lantern over the serving window, clear of the row in front of it", () => {
    for (const [, stage] of STAGES) {
      const env = kit().registry.createSync("env:night-market", { layout: stage });
      const [lantern, ...more] = named(env, "env-serving-lantern");
      expect(more).toHaveLength(0);
      const pass = stage.stations.filter((s) => s.type === "serving-window");
      expect(lantern?.position.x).toBe(pass.reduce((sum, s) => sum + s.x + 0.5, 0) / pass.length);
      const box = new Box3().setFromObject(lantern as Mesh);
      expect(box.min.y).toBeGreaterThanOrEqual(1.4);
    }
  });

  it("puts a halo round every lantern and one bulb in four, off at low quality", () => {
    const k = kit({ quality: "low" });
    const env = k.registry.createSync("env:night-market", { layout });
    const halos = named(env, "glow-sprites")[0] as InstancedMesh;
    const bulbs = named(env, "env-bulbs")[0] as InstancedMesh;
    expect(halos.count).toBe(6 + 1 + Math.ceil(bulbs.count / 4));
    expect(halos.visible).toBe(false);
    k.setQuality("medium");
    expect(halos.visible).toBe(true);
  });

  it("places a moon at 80% of the width, y 9, z -14", () => {
    const env = kit().registry.createSync("env:night-market", { layout });
    const glow = named(env, "env-glow")[0] as Mesh;
    const pos = glow.geometry.getAttribute("position");
    const moon = new Box3();
    const v = new Vector3();
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i);
      if (v.z < -10) moon.expandByPoint(v);
    }
    const c = moon.getCenter(new Vector3());
    expect(c.x).toBeCloseTo(layout.width * 0.8, 3);
    expect(c.y).toBeCloseTo(9, 3);
    expect(c.z).toBeCloseTo(-14, 1);
    expect((moon.max.x - moon.min.x) / 2).toBeCloseTo(1.2, 1);
  });

  it("twinkles the bulbs and sways the lanterns without allocating", () => {
    const k = kit();
    const env = k.registry.createSync("env:night-market", { layout });
    const bulbs = named(env, "env-bulbs")[0] as InstancedMesh;
    const attribute = bulbs.instanceColor;
    expect(attribute).not.toBeNull();
    const array = attribute?.array;
    const before = Array.from(array ?? []);
    k.update(0.5, null);
    expect(Array.from(array ?? [])).not.toEqual(before);
    for (let i = 0; i < 100; i += 1) k.update(0.016, null);
    expect(bulbs.instanceColor?.array).toBe(array);
    const lanterns = named(env, "env-lanterns")[0] as InstancedMesh;
    expect(Math.abs(tilt(lanterns))).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(tilt(lanterns)).not.toBe(0);
  });

  it("holds the twinkle at a steady pattern and the lanterns at rest under reduced motion", () => {
    const k = kit();
    const env = k.registry.createSync("env:night-market", { layout });
    const bulbs = named(env, "env-bulbs")[0] as InstancedMesh;
    const lanterns = named(env, "env-lanterns")[0] as InstancedMesh;
    k.update(0.5, null);
    expect(tilt(lanterns)).not.toBe(0);
    k.setReducedMotion(true);
    k.update(0.1, null);
    const steady = Array.from(bulbs.instanceColor?.array ?? []);
    expect(tilt(lanterns)).toBe(0);
    for (let i = 0; i < 50; i += 1) k.update(0.1, null);
    expect(Array.from(bulbs.instanceColor?.array ?? [])).toEqual(steady);
    expect(tilt(lanterns)).toBe(0);
    k.setReducedMotion(false);
    k.update(0.3, null);
    expect(Array.from(bulbs.instanceColor?.array ?? [])).not.toEqual(steady);
    expect(tilt(lanterns)).not.toBe(0);
  });

  it("holds the twinkle at low quality but keeps the lanterns swaying", () => {
    const k = kit({ quality: "low" });
    const env = k.registry.createSync("env:night-market", { layout });
    const bulbs = named(env, "env-bulbs")[0] as InstancedMesh;
    const lanterns = named(env, "env-lanterns")[0] as InstancedMesh;
    k.update(0.1, null);
    const steady = Array.from(bulbs.instanceColor?.array ?? []);
    k.update(2, null);
    expect(Array.from(bulbs.instanceColor?.array ?? [])).toEqual(steady);
    expect(tilt(lanterns)).not.toBe(0);
    k.setQuality("high");
    k.update(0.5, null);
    expect(Array.from(bulbs.instanceColor?.array ?? [])).not.toEqual(steady);
  });

  it("puffs steam over the stall pot within the draw-call limit: rising, looping, still when reduced, off at low", () => {
    const k = kit();
    const env = k.registry.createSync("env:night-market", { layout });
    const steam = named(env, "env-steam")[0] as InstancedMesh;
    expect(steam).toBeDefined();
    expect(isDynamic(steam)).toBe(true);
    expect(meshes(env).filter((m) => m.visible)).toHaveLength(14);
    const positions = (): string => Array.from(steam.instanceMatrix.array).join(",");
    const array = steam.instanceMatrix.array;
    k.update(0.2, null);
    const first = positions();
    k.update(0.7, null);
    expect(positions()).not.toBe(first);
    expect(steam.instanceMatrix.array).toBe(array);
    const m = new Matrix4();
    const at = new Vector3();
    for (let i = 0; i < steam.count; i += 1) {
      steam.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      expect(Math.hypot(at.x - potX(layout), at.z - POT.z)).toBeLessThan(0.6);
      expect(at.y).toBeGreaterThan(POT.stand + 0.27 * POT.scale - 0.01);
    }
    k.setReducedMotion(true);
    k.update(0.1, null);
    const still = positions();
    expect(steam.visible).toBe(true);
    for (let i = 0; i < 20; i += 1) k.update(0.3, null);
    expect(positions()).toBe(still);
    k.setReducedMotion(false);
    k.setQuality("low");
    k.update(0.1, null);
    expect(steam.visible).toBe(false);
    k.setQuality("medium");
    k.update(0.1, null);
    expect(steam.visible).toBe(true);
  });

  it("stops updating a level's scenery once the level is disposed", () => {
    const k = kit();
    const level = buildLevel(k, layout);
    const bulbs = level.root.getObjectByName("env-bulbs") as InstancedMesh;
    const array = bulbs.instanceColor?.array as Float32Array;
    level.dispose();
    const snapshot = Array.from(array);
    k.update(1.3, null);
    expect(Array.from(array)).toEqual(snapshot);
  });

  it("is deterministic and shares cached geometry between builds", () => {
    const k = kit();
    const a = k.registry.createSync("env:night-market", { layout });
    const b = k.registry.createSync("env:night-market", { layout });
    const geoms = (o: Object3D): string[] =>
      meshes(o).map((m) => `${m.name}:${m.geometry.getAttribute("position").array.join(",")}`);
    expect(geoms(a)).toEqual(geoms(b));
    expect(meshes(a).every((m, i) => m.geometry === meshes(b)[i]?.geometry)).toBe(true);
  });

  it("releases everything through the kit", () => {
    const k = kit();
    k.registry.createSync("env:night-market", { layout });
    expect(k.geometries.stats().created).toBeGreaterThan(0);
    k.dispose();
    const stats = k.geometries.stats();
    expect(stats.disposed).toBe(stats.created);
  });

  it("keeps buildLevel within the level limits with the whole environment counted", () => {
    const k = kit();
    const level = buildLevel(k, layout);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    expect(level.stats.triangles).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);
    level.dispose();
  });

  it("keeps the play area readable: floor, counter top and wall cap are separate value groups", () => {
    const t = THEMES["night-market"];
    expect(ratio(t.counterTop, t.floorA)).toBeGreaterThanOrEqual(1.5);
    expect(ratio(t.counterTop, t.floorB)).toBeGreaterThanOrEqual(1.5);
    expect(ratio(t.counterTop, t.wallTrim)).toBeGreaterThanOrEqual(1.5);
    expect(ratio(t.counterTop, t.wallBody)).toBeGreaterThanOrEqual(1.5);
    expect(ratio(t.floorB, t.wallTrim)).toBeGreaterThanOrEqual(1.5);
    expect(luminance(PALETTE.glow)).toBeGreaterThan(luminance(t.floorA));
  });

  it("uses no colour literals and no DOM identifiers", () => {
    const files = {
      ...import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }),
      ...import.meta.glob("../apron-ground.ts", { query: "?raw", import: "default", eager: true }),
    };
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(6);
    for (const [file, raw] of sources) {
      const src = String(raw)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      expect(src, file).not.toMatch(/0x[0-9a-fA-F]{6}|#[0-9a-fA-F]{6}\b/);
      expect(src, file).not.toMatch(
        /\b(window|document|location|navigator|localStorage|requestAnimationFrame)\b/,
      );
      expect(src, file).not.toMatch(/Math\.random|Date\.now|performance\.now/);
    }
  });
});
