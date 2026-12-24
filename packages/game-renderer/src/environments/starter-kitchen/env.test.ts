import { Box3, Color, Frustum, Matrix4, Mesh, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { createLightingRig } from "../../scene/lighting";
import { THEMES } from "../../style/palette";
import { BUDGETS, DIMENSIONS } from "../../style/proportions";
import { measure } from "../../testing/model-assertions";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { LEVEL_FIXTURES } from "../fixtures";
import { buildLevel } from "../level-builder";
import { LAWN_Y } from "./garden-parts";
import { GARDEN } from "./palette";
import { wallPlan } from "./wall-parts";
import { FRONT_WALL_MAX_Y } from "./wall-top-parts";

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

  it("has an upper wall at the back and nothing in front of the front wall that could hide a counter", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    const box = new Box3();
    for (const mesh of meshes(env)) box.union(new Box3().setFromObject(mesh));
    expect(box.max.y).toBeGreaterThanOrEqual(2.4);
    const front = vertices(env).filter(
      (v) => v.z > layout.height && v.x >= 0 && v.x <= layout.width,
    );
    expect(front.length).toBeGreaterThan(0);
    expect(Math.max(...front.map((v) => v.y))).toBeLessThanOrEqual(0.6);
  });

  it("lays a striped lawn past the edge of the widest screens and sand under the floor", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    const ground = meshes(env).find((m) => m.name === "env-ground") as Mesh;
    const box = new Box3().setFromObject(ground);
    expect(box.min.x).toBeLessThanOrEqual(-16);
    expect(box.max.x).toBeGreaterThanOrEqual(layout.width + 16);
    expect(box.min.z).toBeLessThanOrEqual(-8);
    expect(box.max.z).toBeGreaterThanOrEqual(layout.height + 8);
    expect(box.max.y).toBeLessThan(0);
    const pos = ground.geometry.getAttribute("position");
    const color = ground.geometry.getAttribute("color");
    /** The colours of the flat pieces that have a corner at height `y`. */
    const colorsAt = (y: number): Set<string> => {
      const found = new Set<string>();
      for (let i = 0; i < pos.count; i += 1) {
        if (Math.abs(pos.getY(i) - y) > 0.001) continue;
        found.add(new Color().setRGB(color.getX(i), color.getY(i), color.getZ(i)).getHexString());
      }
      return found;
    };
    const hex = (value: number): string => new Color(value).getHexString();
    expect(colorsAt(LAWN_Y)).toEqual(
      new Set([hex(THEMES["starter-kitchen"].ground), hex(GARDEN.lawnStripe)]),
    );
    expect(colorsAt(box.max.y)).toEqual(new Set([hex(GARDEN.sand)]));
  });

  it("grows a hedge on three sides, trees on both and lays a path at the back", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    const boxOf = (name: string): Box3 =>
      new Box3().setFromObject(meshes(env).find((m) => m.name === name) as Mesh);
    const { width, height } = layout;
    const front = boxOf("env-front");
    expect(front.min.x).toBeLessThan(0);
    expect(front.max.x).toBeGreaterThan(width);
    expect(front.min.z).toBeGreaterThan(height);
    for (const box of [boxOf("env-left"), boxOf("env-right")]) {
      expect(box.max.y).toBeGreaterThan(2);
      expect(box.min.z).toBeLessThan(0);
      expect(box.max.z).toBeGreaterThan(height - 1);
    }
    expect(boxOf("env-left").max.x).toBeLessThanOrEqual(0);
    expect(boxOf("env-right").min.x).toBeGreaterThanOrEqual(width);
    expect(boxOf("env-path").max.z).toBeLessThan(0);
  });

  it.each([
    [12, 9],
    [14, 10],
  ])("has the trees on the right throw their whole shadow, in a kitchen of %i x %i", (w, h) => {
    const wall = "#".repeat(w);
    const rows = [wall, ...Array.from({ length: h - 2 }, () => `#${".".repeat(w - 2)}#`), wall];
    const k = kit();
    const level = buildLevel(k, layoutFromAscii("starter-kitchen", rows, {}));
    const rig = createLightingRig(k, "starter-kitchen");
    rig.fitShadow(level.bounds);
    const camera = rig.key.shadow.camera;
    camera.updateMatrixWorld(true);
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const light = rig.key.position.clone().sub(rig.key.target.position).normalize();
    const env = k.registry.createSync("env:starter-kitchen", { layout: level.layout });
    const right = meshes(env).filter((m) => m.name === "env-right");
    // Only trees reach this height out there: the mop leans by the wall.
    const crowns = right.flatMap(vertices).filter((v) => v.x > w + 1 && v.y > 0.8);
    // Both of them stand there.
    for (const [x, z] of [
      [w + 2.6, 3],
      [w + 3.2, 6.6],
    ] as const) {
      const near = crowns.filter((v) => Math.hypot(v.x - x, v.z - z) < 1.5);
      expect(near.length, `the tree at ${x}, ${z}`).toBeGreaterThan(100);
    }
    for (const v of crowns) {
      const onLawn = v.clone().addScaledVector(light, -(v.y - LAWN_Y) / light.y);
      expect(frustum.containsPoint(v) && frustum.containsPoint(onLawn), v.toArray().join()).toBe(
        true,
      );
    }
    level.dispose();
  });

  it("finishes the top of every wall within its own cells, low at the front", () => {
    const env = kit().registry.createSync("env:starter-kitchen", { layout });
    const { back, side, front } = DIMENSIONS.wallHeight;
    const { width, height } = layout;
    for (const [name, y, top, cells] of [
      ["env-top-back", back, back + 0.1, [0, 0, width, 1]],
      ["env-top-left", side, side + 0.1, [0, 1, 1, height - 1]],
      ["env-top-right", side, side + 0.1, [width - 1, 1, width, height - 1]],
      ["env-top-front", front, FRONT_WALL_MAX_Y, [0, height - 1, width, height]],
    ] as const) {
      const box = new Box3().setFromObject(meshes(env).find((m) => m.name === name) as Mesh);
      expect(box.min.y, name).toBeGreaterThanOrEqual(y - 0.1);
      expect(box.max.y, name).toBeLessThanOrEqual(top);
      expect(box.min.x, name).toBeGreaterThanOrEqual(cells[0]);
      expect(box.min.z, name).toBeGreaterThanOrEqual(cells[1]);
      expect(box.max.x, name).toBeLessThanOrEqual(cells[2]);
      expect(box.max.z, name).toBeLessThanOrEqual(cells[3]);
    }
    // Lower than the worktops behind it: what lies on the front row is never hidden.
    expect(FRONT_WALL_MAX_Y).toBeLessThan(0.62);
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
    const sources = Object.entries(files).filter(
      ([name]) => !name.endsWith(".test.ts") && name !== "./palette.ts",
    );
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
