import { Box3, Color, Mesh, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { BUDGETS } from "../../style/proportions";
import { measure } from "../../testing/model-assertions";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { LEVEL_FIXTURES } from "../fixtures";
import { buildLevel } from "../level-builder";
import { wallPlan } from "./wall-parts";

const kits: RendererKit[] = [];
const kit = (): RendererKit => {
  const k = createRendererKit();
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const fixture = LEVEL_FIXTURES["starter-kitchen"];
const layout = layoutFromAscii("starter-kitchen", fixture.rows, fixture.crates);

function meshes(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (o instanceof Mesh) found.push(o);
  });
  return found;
}

/** Every world-space vertex of every mesh. */
function vertices(root: Object3D): Vector3[] {
  const out: Vector3[] = [];
  for (const mesh of meshes(root)) {
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i += 1) {
      out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    }
  }
  return out;
}

describe("env:starter-kitchen", () => {
  it("is registered, fresh, not a blockout, and tagged as an env", () => {
    const k = kit();
    expect(k.registry.isBlockout("env:starter-kitchen")).toBe(false);
    const a = k.registry.createSync("env:starter-kitchen", { theme: "starter-kitchen", layout });
    const b = k.registry.createSync("env:starter-kitchen", { theme: "starter-kitchen", layout });
    expect(a).not.toBe(b);
    expect(getModelMeta(a)).toMatchObject({
      key: "env:starter-kitchen",
      family: "env",
      blockout: false,
    });
  });

  it("falls back to the fixture layout without a variant layout", () => {
    const a = kit().registry.createSync("env:starter-kitchen");
    expect(measure(a).triangles).toBeGreaterThan(0);
  });

  it("stays out of the play area", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    expectEnvRespectsGrid(env, layout);
  });

  it.each([
    [12, 9],
    [11, 8],
  ])("stays out of the play area of a smaller kitchen, %i x %i", (width, height) => {
    const wall = "#".repeat(width);
    const rows = [
      wall,
      ...Array.from({ length: height - 2 }, () => `#${".".repeat(width - 2)}#`),
      wall,
    ];
    const small = layoutFromAscii("starter-kitchen", rows, {});
    expectEnvRespectsGrid(
      kit().registry.createSync("env:starter-kitchen", { layout: small }),
      small,
    );
  });

  it.each([11, 12, 13, 14, 17])("hangs nothing over anything else on a wall of %i", (width) => {
    const plan = wallPlan(width);
    const spans = [plan.shelf, plan.panes, plan.rail, plan.clock].map(([x, w]) => [
      x - w / 2,
      x + w / 2,
    ]);
    const edges = spans.flat();
    expect(edges).toEqual([...edges].sort((a, b) => a - b));
    expect(edges[0]).toBeGreaterThan(0.5);
    expect(edges.at(-1)).toBeLessThan(width - 0.5);
  });

  it("keeps the wall of the 14-tile kitchen as it was", () => {
    expect(wallPlan(14).shelf[0]).toBe(14 / 3);
  });

  it("stays within the environment budget", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    expect(triangleCount(env)).toBeLessThanOrEqual(BUDGETS.env.triangles ?? Infinity);
    expect(meshes(env).length).toBeLessThanOrEqual(BUDGETS.env.drawCalls);
  });

  it("has an upper wall at the back and nothing tall in front of the front wall", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    const box = new Box3();
    for (const mesh of meshes(env)) box.union(new Box3().setFromObject(mesh));
    expect(box.max.y).toBeGreaterThanOrEqual(2.4);
    const front = vertices(env).filter((v) => v.z > layout.height);
    expect(front.length).toBeGreaterThan(0);
    expect(Math.max(...front.map((v) => v.y))).toBeLessThanOrEqual(0.35);
  });

  it("puts the apron ground 0.05 below the floor, 8 past the grid, darker at the edge", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    const ground = meshes(env).find((m) => m.name === "env-ground");
    expect(ground).toBeDefined();
    const box = new Box3().setFromObject(ground as Mesh);
    expect(box.min.x).toBeCloseTo(-8);
    expect(box.max.x).toBeCloseTo(layout.width + 8);
    expect(box.min.z).toBeCloseTo(-8);
    expect(box.max.z).toBeCloseTo(layout.height + 8);
    expect(box.max.y).toBeCloseTo(-0.05);
    const pos = (ground as Mesh).geometry.getAttribute("position");
    const color = (ground as Mesh).geometry.getAttribute("color");
    let centre = Infinity;
    let edge = Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      const d = Math.hypot(pos.getX(i) - layout.width / 2, pos.getZ(i) - layout.height / 2);
      if (d < 1) centre = color.getX(i);
      if (d > 12) edge = Math.min(edge, color.getX(i));
    }
    const theme = THEMES["starter-kitchen"];
    expect(edge / new Color(theme.ground).r).toBeCloseTo(0.8, 2);
    // Under the grid the ground is the floor's side colour, so slab gaps read as grout.
    expect(centre).toBeCloseTo(new Color(theme.floorSide).r, 5);
  });

  it("dresses the back wall with jars, a window, a rail and a clock above 1.4", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    for (const name of ["env-jars", "env-rail", "env-panes", "env-wall"]) {
      const mesh = meshes(env).find((m) => m.name === name);
      expect(mesh, name).toBeDefined();
    }
    const jars = meshes(env).find((m) => m.name === "env-jars") as Mesh;
    const box = new Box3().setFromObject(jars);
    expect(box.min.y).toBeGreaterThan(1.6);
    expect(box.max.y - box.min.y).toBeLessThan(0.3);
  });

  it("is deterministic and shares cached geometry between builds", () => {
    const k = kit();
    const a = k.registry.createSync("env:starter-kitchen", { layout });
    const b = k.registry.createSync("env:starter-kitchen", { layout });
    const geoms = (o: Object3D): string[] =>
      meshes(o).map((m) => `${m.name}:${m.geometry.getAttribute("position").array.join(",")}`);
    expect(geoms(a)).toEqual(geoms(b));
    expect(meshes(a).every((m, i) => m.geometry === meshes(b)[i]?.geometry)).toBe(true);
  });

  it("releases everything through the kit", () => {
    const k = kit();
    k.registry.createSync("env:starter-kitchen", { layout });
    const created = k.geometries.stats().created;
    expect(created).toBeGreaterThan(0);
    k.dispose();
    const stats = k.geometries.stats();
    expect(stats.disposed).toBe(stats.created);
  });

  it("keeps buildLevel within the level limits, measuring everything but station handles and gangplanks", () => {
    const k = kit();
    const level = buildLevel(k, layout);
    let calls = 0;
    let tris = 0;
    for (const child of level.root.children) {
      if (child.name === "stations" || child.name === "live") continue;
      child.traverse((o) => {
        if (o instanceof Mesh && o.visible) {
          calls += 1;
          tris += triangleCount(o);
        }
      });
    }
    expect(calls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    expect(tris).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    level.dispose();
  });

  it("uses no colour literals and no DOM identifiers", () => {
    const files = {
      ...import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }),
      ...import.meta.glob("../test-kitchen/*.ts", {
        query: "?raw",
        import: "default",
        eager: true,
      }),
      ...import.meta.glob("../apron-ground.ts", { query: "?raw", import: "default", eager: true }),
    };
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(7);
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
