import { hostConsole } from "../host-console";
import {
  Box3,
  InstancedMesh,
  Mesh,
  Points,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { expect } from "vitest";
import { meanLuminance, triangleCount } from "../geometry";
import {
  INGREDIENT_LOOKS,
  type IngredientId,
  type IngredientLook,
  type ModelFamily,
  type ModelKey,
} from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import type { Vec3 } from "../types";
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
    // A mesh with a material array draws once per material group.
    drawCalls += Array.isArray(o.material) ? Math.max(o.geometry.groups.length, 1) : 1;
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

export interface EmptyOption {
  /** The env family is empty by design; everything else must have geometry. */
  readonly allowEmpty?: boolean;
}

export function expectFitsFootprint(
  object: Object3D,
  halfX: number,
  halfZ: number,
  maxY: number,
  options: EmptyOption = {},
): void {
  const { box } = measure(object);
  if (box.isEmpty()) {
    expect(
      options.allowEmpty === true,
      "empty bounding box: the model has no visible geometry",
    ).toBe(true);
    return;
  }
  const ok =
    Math.max(-box.min.x, box.max.x) <= halfX + EPSILON &&
    Math.max(-box.min.z, box.max.z) <= halfZ + EPSILON &&
    box.max.y <= maxY + EPSILON;
  expect(
    ok,
    `box ${describeBox(box)} does not fit half-extents ${halfX} x ${halfZ}, max y ${maxY}`,
  ).toBe(true);
}

export function expectOnGround(
  object: Object3D,
  tolerance = 0.005,
  options: EmptyOption = {},
): void {
  const { box } = measure(object);
  if (box.isEmpty()) {
    expect(
      options.allowEmpty === true,
      "empty bounding box: the model has no visible geometry",
    ).toBe(true);
    return;
  }
  expect(
    Math.abs(box.min.y),
    `lowest point ${box.min.y.toFixed(4)} is not on the ground`,
  ).toBeLessThanOrEqual(tolerance);
}

/** Tolerance (world units) of expectModelMeta for footprints and anchors. */
export const META_TOLERANCE = 0.01;

export interface ModelMetaExpectation extends EmptyOption {
  readonly key: ModelKey;
  readonly family: ModelFamily;
  /**
   * How much smaller than the declared footprint the model may be, for models whose footprint is deliberately the
   * tile they occupy. Default 0: the measured half-extents must match the declared footprint within META_TOLERANCE.
   */
  readonly footprintSlack?: number;
}

const finite = (point: Vec3): boolean => point.every((v) => Number.isFinite(v));

/**
 * Checks a real (non-blockout) model's metadata: key and family as expected, blockout false, the declared footprint
 * equal to the measured half-extents (within META_TOLERANCE, or up to `footprintSlack` larger), and the anchors the
 * family needs present, finite and in bounds. Anchors are checked against the measured box: x and z inside it, and
 * "top" and "contents" also inside its height; "ring" and "fx" may float above the model (y >= the box bottom).
 *
 * Required anchors follow the plan's Public API (ModelAnchors): `top` is "where an item placed on this model sits
 * (stations)", `contents` is the content slots "(cookware, containers)", and `ring` is where a station's progress ring
 * floats. So stations require top and ring, cookware and containers require contents, and chef, ingredient, item,
 * dish, tile and env models require none. fx, liquidRadius and so on stay optional everywhere.
 * With allowEmpty the box checks are skipped; key, family, blockout and anchor finiteness are still checked.
 */
export function expectModelMeta(object: Object3D, expected: ModelMetaExpectation): void {
  const name = expected.key;
  const meta = getModelMeta(object);
  expect(meta, `${name}: no model meta`).not.toBeNull();
  if (meta === null) return;
  expect(meta.key, `${name}: meta.key`).toBe(expected.key);
  expect(meta.family, `${name}: meta.family`).toBe(expected.family);
  expect(meta.blockout, `${name}: meta.blockout is true, so this is still a blockout`).toBe(false);

  const { anchors } = meta;
  const needsTop = expected.family === "station";
  const needsRing = expected.family === "station";
  const needsContents = expected.family === "cookware" || expected.family === "container";
  if (needsTop) expect(anchors.top, `${name}: missing anchors.top`).toBeDefined();
  if (needsRing) expect(anchors.ring, `${name}: missing anchors.ring`).toBeDefined();
  if (needsContents) {
    expect(anchors.contents?.length ?? 0, `${name}: missing anchors.contents`).toBeGreaterThan(0);
  }
  const named: [string, Vec3, boolean][] = [];
  if (anchors.top) named.push(["top", anchors.top, true]);
  anchors.contents?.forEach((point, i) => named.push([`contents[${i}]`, point, true]));
  if (anchors.ring) named.push(["ring", anchors.ring, false]);
  if (anchors.fx) named.push(["fx", anchors.fx, false]);
  for (const [label, point] of named) {
    expect(finite(point), `${name}: anchor ${label} (${point.join(", ")}) is not finite`).toBe(
      true,
    );
  }

  const { box } = measure(object);
  if (box.isEmpty()) {
    expect(expected.allowEmpty === true, `${name}: empty bounding box`).toBe(true);
    return;
  }
  const [halfX, halfZ] = meta.footprint;
  const slack = expected.footprintSlack ?? 0;
  const matches = (declared: number, measured: number, axis: string): void => {
    expect(
      measured,
      `${name}: model is bigger than its declared footprint (${axis} half-extent ${measured.toFixed(3)} > ${declared})`,
    ).toBeLessThanOrEqual(declared + META_TOLERANCE);
    expect(
      measured,
      `${name}: declared footprint is larger than the model (${axis} half-extent ${measured.toFixed(3)} vs declared ${declared}, slack ${slack})`,
    ).toBeGreaterThanOrEqual(declared - META_TOLERANCE - slack);
  };
  matches(halfX, Math.max(-box.min.x, box.max.x), "x");
  matches(halfZ, Math.max(-box.min.z, box.max.z), "z");

  for (const [label, point, inside] of named) {
    const [x, y, z] = point;
    const ok =
      x >= box.min.x - META_TOLERANCE &&
      x <= box.max.x + META_TOLERANCE &&
      z >= box.min.z - META_TOLERANCE &&
      z <= box.max.z + META_TOLERANCE &&
      (inside
        ? y >= box.min.y - META_TOLERANCE && y <= box.max.y + META_TOLERANCE
        : y >= box.min.y - META_TOLERANCE);
    expect(
      ok,
      `${name}: anchor ${label} (${point.join(", ")}) is outside the model's measured bounds (${describeBox(box)})`,
    ).toBe(true);
  }
}

type Tree = Object3D[];

function treeOf(root: Object3D): Tree {
  const nodes: Object3D[] = [];
  root.traverse((o) => nodes.push(o));
  return nodes;
}

function sameNumbers(a: ArrayLike<number>, b: ArrayLike<number>, tolerance: number): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs((a[i] as number) - (b[i] as number)) > tolerance) return i;
  }
  return -1;
}

const MATERIAL_PROPS = [
  "color",
  "emissive",
  "roughness",
  "metalness",
  "opacity",
  "transparent",
  "side",
  "vertexColors",
] as const;

function materialLook(material: Material): Record<string, unknown> {
  const record = material as unknown as Record<string, unknown>;
  const look: Record<string, unknown> = { type: material.type };
  for (const prop of MATERIAL_PROPS) {
    const value = record[prop];
    look[prop] =
      typeof value === "object" && value !== null && "getHex" in value
        ? (value as { getHex(): number }).getHex()
        : value;
  }
  return look;
}

/**
 * Two built objects are the same model: the same tree (names, types, visibility, transforms within 1e-9, metadata),
 * and for every mesh the same geometry (attributes, index, draw groups), materials (type, colour, emissive, roughness,
 * metalness, opacity, transparency, side, vertex colours) and, for instanced meshes, count and instance matrices.
 * The failure message names what differs.
 */
export function expectSameModel(a: Object3D, b: Object3D): void {
  const nodesA = treeOf(a);
  const nodesB = treeOf(b);
  expect(nodesB.length, "node count differs").toBe(nodesA.length);
  nodesA.forEach((nodeA, i) => {
    const nodeB = nodesB[i] as Object3D;
    const at = `node ${i} ("${nodeA.name}")`;
    expect(nodeB.type, `${at}: type differs`).toBe(nodeA.type);
    expect(nodeB.name, `${at}: name differs`).toBe(nodeA.name);
    expect(nodeB.visible, `${at}: visibility differs`).toBe(nodeA.visible);
    expect(
      sameNumbers(nodeA.position.toArray(), nodeB.position.toArray(), 1e-9),
      `${at}: position differs`,
    ).toBe(-1);
    expect(
      sameNumbers(
        [nodeA.rotation.x, nodeA.rotation.y, nodeA.rotation.z],
        [nodeB.rotation.x, nodeB.rotation.y, nodeB.rotation.z],
        1e-9,
      ),
      `${at}: rotation differs`,
    ).toBe(-1);
    expect(
      sameNumbers(nodeA.scale.toArray(), nodeB.scale.toArray(), 1e-9),
      `${at}: scale differs`,
    ).toBe(-1);
    expect(JSON.stringify(nodeB.userData), `${at}: metadata (userData) differs`).toBe(
      JSON.stringify(nodeA.userData),
    );
    if (!(nodeA instanceof Mesh || nodeA instanceof Points)) return;
    const meshB = nodeB as Mesh | Points;
    const geoA = nodeA.geometry;
    const geoB = meshB.geometry;
    expect(Object.keys(geoB.attributes), `${at}: geometry attribute names differ`).toEqual(
      Object.keys(geoA.attributes),
    );
    for (const attribute of Object.keys(geoA.attributes)) {
      const differsAt = sameNumbers(
        geoA.getAttribute(attribute).array,
        geoB.getAttribute(attribute).array,
        0,
      );
      expect(
        differsAt,
        `${at}: geometry attribute "${attribute}" differs at element ${differsAt}`,
      ).toBe(-1);
    }
    const indexAt = sameNumbers(geoA.index?.array ?? [], geoB.index?.array ?? [], 0);
    expect(indexAt, `${at}: geometry index differs at element ${indexAt}`).toBe(-1);
    expect(JSON.stringify(geoB.groups), `${at}: geometry draw groups differ`).toBe(
      JSON.stringify(geoA.groups),
    );
    const materialsA = materialsOf(nodeA);
    const materialsB = materialsOf(meshB);
    expect(materialsB.length, `${at}: material count differs`).toBe(materialsA.length);
    materialsA.forEach((material, m) => {
      expect(
        JSON.stringify(materialLook(materialsB[m] as Material)),
        `${at}: material ${m} look differs`,
      ).toBe(JSON.stringify(materialLook(material)));
    });
    if (nodeA instanceof InstancedMesh) {
      const instancedB = meshB as InstancedMesh;
      expect(instancedB.count, `${at}: instance count differs`).toBe(nodeA.count);
      const matricesAt = sameNumbers(
        nodeA.instanceMatrix.array,
        instancedB.instanceMatrix.array,
        1e-9,
      );
      expect(matricesAt, `${at}: instance matrices differ at element ${matricesAt}`).toBe(-1);
    }
  });
}

/** The same key built in two fresh kits gives the same model (see expectSameModel). */
export function expectDeterministic(key: ModelKey, variant?: ModelVariant): void {
  const kitA = createRendererKit();
  const kitB = createRendererKit();
  try {
    expectSameModel(kitA.registry.createSync(key, variant), kitB.registry.createSync(key, variant));
  } finally {
    kitA.dispose();
    kitB.dispose();
  }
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
      luminance >= 0.15 || size >= 0.2,
      `${id}: ${look} is too like its source: luminance differs ${luminance.toFixed(2)} (needs 0.15), size ${size.toFixed(2)} (needs 0.2)`,
    ).toBe(true);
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
