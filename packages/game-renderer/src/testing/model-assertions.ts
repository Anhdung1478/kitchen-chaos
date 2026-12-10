import { hostConsole } from "../host-console";
import {
  Box3,
  Mesh,
  Points,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { expect } from "vitest";
import { meanLuminance, triangleCount } from "../geometry";
import { INGREDIENT_LOOKS, type IngredientId, type IngredientLook, type ModelKey } from "../keys";
import type { RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import type { ModelVariant } from "../registry";
import { BUDGETS } from "../style/proportions";

export interface ModelMetrics {
  box: Box3;
  size: Vector3;
  triangles: number;
  drawCalls: number;
  materials: ReadonlySet<Material>;
  geometries: ReadonlySet<BufferGeometry>;
  meanLuminance: number;
  /** Sorted "geometry.uuid/material.uuid" of every visible non-dynamic mesh. */
  signature: string;
}

const EPSILON = 1e-4;

function isDynamic(object: Object3D): boolean {
  const kc: unknown = object.userData["kc"];
  return typeof kc === "object" && kc !== null && "dynamic" in kc && kc.dynamic === true;
}

/** Visible drawable objects (Mesh, InstancedMesh, Points) with whether they sit under a dynamic node. */
function drawables(root: Object3D): { object: Mesh | Points; dynamic: boolean }[] {
  const found: { object: Mesh | Points; dynamic: boolean }[] = [];
  const walk = (o: Object3D, dynamic: boolean): void => {
    if (!o.visible) return;
    const here = dynamic || isDynamic(o);
    if (o instanceof Mesh || o instanceof Points) found.push({ object: o, dynamic: here });
    for (const child of o.children) walk(child, here);
  };
  walk(root, false);
  return found;
}

const materialsOf = (object: Mesh | Points): Material[] =>
  Array.isArray(object.material) ? object.material : [object.material];

/**
 * The bounding box is precise (vertex based) and leaves out invisible meshes and the smoke wisp, whose puffs rise
 * outside the rest pose.
 */
export function measure(object: Object3D): ModelMetrics {
  object.updateWorldMatrix(true, true);
  const box = new Box3();
  const materials = new Set<Material>();
  const geometries = new Set<BufferGeometry>();
  const signature: string[] = [];
  let drawCalls = 0;
  for (const { object: o, dynamic } of drawables(object)) {
    drawCalls += 1;
    for (const material of materialsOf(o)) materials.add(material);
    geometries.add(o.geometry);
    if (o.name !== "smoke-wisp") {
      box.union(new Box3().setFromObject(o, true));
    }
    if (!dynamic)
      signature.push(
        `${o.geometry.uuid}/${materialsOf(o)
          .map((m) => m.uuid)
          .join("+")}`,
      );
  }
  const size = box.isEmpty() ? new Vector3() : box.getSize(new Vector3());
  return {
    box,
    size,
    triangles: triangleCount(object),
    drawCalls,
    materials,
    geometries,
    meanLuminance: meanLuminance(object),
    signature: signature.sort().join(","),
  };
}

const describeBox = (box: Box3): string =>
  box.isEmpty()
    ? "empty"
    : `min (${box.min
        .toArray()
        .map((v) => v.toFixed(3))
        .join(", ")}) max (${box.max
        .toArray()
        .map((v) => v.toFixed(3))
        .join(", ")})`;

export function expectFitsFootprint(
  object: Object3D,
  halfX: number,
  halfZ: number,
  maxY: number,
): void {
  const { box } = measure(object);
  if (box.isEmpty()) return;
  const ok =
    Math.max(-box.min.x, box.max.x) <= halfX + EPSILON &&
    Math.max(-box.min.z, box.max.z) <= halfZ + EPSILON &&
    box.max.y <= maxY + EPSILON;
  expect(
    ok,
    `box ${describeBox(box)} does not fit half-extents ${halfX} x ${halfZ}, max y ${maxY}`,
  ).toBe(true);
}

export function expectOnGround(object: Object3D, tolerance = 0.005): void {
  const { box } = measure(object);
  if (box.isEmpty()) return;
  expect(
    Math.abs(box.min.y),
    `lowest point ${box.min.y.toFixed(4)} is not on the ground`,
  ).toBeLessThanOrEqual(tolerance);
}

export function expectWithinBudget(object: Object3D, family: keyof typeof BUDGETS): void {
  const budget = BUDGETS[family];
  const m = measure(object);
  if (budget.triangles !== null) {
    expect(m.triangles, `${family} triangles`).toBeLessThanOrEqual(budget.triangles);
  }
  expect(m.drawCalls, `${family} draw calls`).toBeLessThanOrEqual(budget.drawCalls);
}

export function expectNoNewResources(
  kit: RendererKit,
  key: ModelKey,
  count = 5,
  variant?: ModelVariant,
): void {
  kit.registry.createSync(key, variant);
  const materials = kit.materials.stats().created;
  const geometries = kit.geometries.stats().created;
  for (let i = 1; i < count; i += 1) kit.registry.createSync(key, variant);
  expect(kit.materials.stats().created, `${key}: new materials`).toBe(materials);
  expect(kit.geometries.stats().created, `${key}: new geometries`).toBe(geometries);
}

type Pairs = readonly (readonly [string, string])[];

export function expectDistinctLooks(
  looks: Readonly<Record<string, Object3D>>,
  exemptPairs: Pairs = [],
): void {
  const names = Object.keys(looks);
  const signatures = new Map(
    names.map((name) => [name, measure(looks[name] as Object3D).signature]),
  );
  const exempt = (a: string, b: string): boolean =>
    exemptPairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const a = names[i] as string;
      const b = names[j] as string;
      if (exempt(a, b)) continue;
      expect(signatures.get(a), `looks "${a}" and "${b}" are the same`).not.toBe(signatures.get(b));
    }
  }
}

const relativeDifference = (a: number, b: number): number =>
  Math.max(a, b) === 0 ? 0 : Math.abs(a - b) / Math.max(a, b);

function allMeshMaterialsAre(object: Object3D, allowed: readonly Material[]): boolean {
  return drawables(object).every(({ object: o, dynamic }) => {
    if (dynamic || o.name === "smoke-wisp") return true;
    return materialsOf(o).every((m) => allowed.includes(m));
  });
}

export function expectIngredientFamily(
  kit: RendererKit,
  id: IngredientId,
  options: { exemptPairs?: Pairs } = {},
): void {
  const looks: Record<string, Object3D> = {};
  for (const look of INGREDIENT_LOOKS[id]) {
    const key = `ingredient:${id}:${look}`;
    const object = kit.registry.createSync(key);
    looks[look] = object;
    const label = key;
    expectFitsFootprint(object, 0.25, 0.25, 0.4);
    expectOnGround(object);
    expectWithinBudget(object, "ingredient");
    expectNoNewResources(kit, key);
    const meta = getModelMeta(object);
    expect(meta?.layer, `${label}: meta.layer`).toBeDefined();
    expect(meta?.pieces ?? 0, `${label}: meta.pieces`).toBeGreaterThanOrEqual(1);
  }
  expectDistinctLooks(looks, options.exemptPairs);

  const get = (look: IngredientLook): Object3D | undefined => looks[look];
  const raw = get("raw");
  const chopped = get("chopped");
  if (raw && chopped) {
    expect(getModelMeta(chopped)?.pieces ?? 0, `${id}: chopped pieces`).toBeGreaterThanOrEqual(3);
    expect(getModelMeta(raw)?.pieces, `${id}: raw pieces`).toBe(1);
    const r = measure(raw).size;
    const c = measure(chopped).size;
    const height = relativeDifference(r.y, c.y);
    const area = relativeDifference(r.x * r.z, c.x * c.z);
    expect(
      Math.max(height, area),
      `${id}: chopped must differ from raw by 20% in height or footprint area`,
    ).toBeGreaterThanOrEqual(0.2);
  }

  const source = chopped ?? raw;
  for (const look of INGREDIENT_LOOKS[id]) {
    const cooked = get(look);
    if (!cooked || !look.startsWith("cooked") || !source) continue;
    const c = measure(cooked);
    const s = measure(source);
    const luminance = relativeDifference(c.meanLuminance, s.meanLuminance);
    const size = Math.max(
      relativeDifference(c.size.x, s.size.x),
      relativeDifference(c.size.y, s.size.y),
      relativeDifference(c.size.z, s.size.z),
    );
    expect(
      Math.max(luminance, size),
      `${id}: ${look} must differ from its source in luminance (15%) or size (20%)`,
    ).toBeGreaterThanOrEqual(0.15);
    if (luminance < 0.15)
      expect(size, `${id}: ${look} size difference`).toBeGreaterThanOrEqual(0.2);
    expect(
      allMeshMaterialsAre(cooked, [kit.materials.glossy, kit.materials.liquid]),
      `${id}: ${look} must use the glossy or liquid material`,
    ).toBe(true);
  }

  const burnt = get("burnt");
  if (burnt) {
    expect(measure(burnt).meanLuminance, `${id}: burnt luminance`).toBeLessThanOrEqual(0.05);
    expect(burnt.getObjectByName("smoke-wisp"), `${id}: burnt needs a smoke wisp`).toBeDefined();
  }
}

/** Replaces hostConsole.warn, hostConsole.error and hostConsole.log until restore(); every message lands in warnings. */
export function captureConsole(): { warnings: string[]; restore(): void } {
  const warnings: string[] = [];
  const original = { warn: hostConsole.warn, error: hostConsole.error, log: hostConsole.log };
  const capture = (...args: unknown[]): void => {
    warnings.push(args.map(String).join(" "));
  };
  hostConsole.warn = capture;
  hostConsole.error = capture;
  hostConsole.log = capture;
  return {
    warnings,
    restore() {
      hostConsole.warn = original.warn;
      hostConsole.error = original.error;
      hostConsole.log = original.log;
    },
  };
}
