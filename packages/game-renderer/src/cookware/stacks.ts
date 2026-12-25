import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Mesh,
  Sphere,
  Vector3,
  type Object3D,
  type TypedArray,
} from "three";
import { createPrng } from "../geometry.js";
import type { ContainerId } from "../keys.js";
import type { RendererKit } from "../kit.js";
import { markDynamic } from "../meta.js";
import { buildSmoothHull, provideDirections } from "../overlays/smooth-hull.js";
import {
  bowlGeometry,
  bowlRimGeometry,
  lacquerBowlGeometry,
  lacquerRimGeometry,
  plateGeometry,
  plateRimGeometry,
} from "./containers.js";

export { bowlGeometry, plateGeometry } from "./containers.js";

/** How much higher one dish of each kind stands than the one under it. */
export type PileSteps = Readonly<Record<ContainerId, number>>;

/**
 * How much higher each further dish of a pile stands than the one under it. The camera looks down so steeply that a
 * rise shows as little more than half of itself: this one is two pixels in the largest kitchen of a 1280x720 window.
 */
export const STACK_STEPS = {
  clean: { plate: 0.075, bowl: 0.075 },
  dirty: { plate: 0.075, bowl: 0.078 },
} as const satisfies Record<string, PileSteps>;
/**
 * So many steps are drawn in full, enough for all the dishes of any stage: 7 clean ones of a kind, or 9 dirty ones. A
 * higher pile packs closer, all of it alike, so that it still fits its station and hides no chef.
 */
const FULL_STEPS = { clean: 6, dirty: 8 } as const;
/** The closest that dishes are packed: any closer and the lip of a bowl would show inside the next one. */
const CLOSEST = 0.72;

/**
 * The dishes of a pile lie a little out of line, on a circle this wide. A dish that lies nearer to the camera than the
 * one under it hides some of its own rise, so this must stay small beside the step.
 */
const ASKEW = { clean: 0.005, dirty: 0.006 } as const;
/** The angle from one dish's lean to the next: small, so that a pile winds up slowly and no dish jumps out of line. */
const LEAN_TURN = Math.PI / 3;
/** Only a dirty dish is seen to be turned: by its leftovers. */
const DIRTY_YAW = 0.3;
/** Every other dish, from the top down, is a little darker. */
const ODD_TINT = 0.88;

/** How far from its pile an arriving dish may be, in the pile's space. */
const ARRIVAL_REACH = 4;

/** Name of the one mesh that draws a pile. */
const STACK = "stack";

export interface PileOptions {
  readonly dirty: boolean;
  /** The most plates and bowls it shows; 0 for a pile without the kind. */
  readonly plates: number;
  readonly bowls: number;
  /** Where the middle of each kind's own pile is (x, z). Without it the bowls stand on the plates. */
  readonly apart?: {
    readonly plates: readonly [number, number];
    readonly bowls: readonly [number, number];
  };
  /** The rise of each dish in the pile's own space, where the usual one does not suit the scale it is drawn at. */
  readonly steps?: PileSteps;
}

/** What a pile shows and can show; plain numbers in the mesh's userData, so that a clone has its own. */
interface StackInfo {
  readonly plates: number;
  readonly bowls: number;
  readonly maxPlates: number;
  readonly maxBowls: number;
}

/**
 * Every pile of one make: its geometry by count, each built when it is first shown and kept by the kit. Found through
 * the geometry of the mesh, so a clone needs no more state than its counts.
 */
interface Make {
  readonly kit: RendererKit;
  readonly options: PileOptions;
  readonly lacquer: boolean;
}
const MAKE_OF = new WeakMap<BufferGeometry, Make>();

/** One dish of a pile. */
interface Piece {
  readonly geometry: BufferGeometry;
  readonly at: readonly [number, number, number];
  readonly yaw: number;
  readonly tint: number;
}

type DishCounts = Readonly<Record<ContainerId, number>>;

/** The rise of each dish of a kind in a pile of so many. */
function stepOf(options: PileOptions, kind: ContainerId, counts: DishCounts): number {
  const make = options.dirty ? "dirty" : "clean";
  const dishes = options.apart === undefined ? counts.plate + counts.bowl : counts[kind];
  const pack = Math.max(CLOSEST, Math.min(1, FULL_STEPS[make] / Math.max(1, dishes - 1)));
  return (options.steps ?? STACK_STEPS[make])[kind] * pack;
}

/** Dish `index` of a pile, counted from the bottom: how far it lies out of line, and how it is turned. */
function pose(index: number, dirty: boolean): { x: number; z: number; yaw: number } {
  const far = ASKEW[dirty ? "dirty" : "clean"];
  const angle = index * LEAN_TURN;
  return {
    x: far * Math.cos(angle),
    z: far * Math.sin(angle),
    yaw: dirty ? (createPrng(index)() * 2 - 1) * DIRTY_YAW : 0,
  };
}

/** Where the foot of dish `index` of a kind is in a pile of so many dishes: [x, y, z] in the pile's space. */
function footOf(
  options: PileOptions,
  kind: ContainerId,
  index: number,
  counts: DishCounts,
): [number, number, number] {
  const { apart } = options;
  const [x, z] = apart === undefined ? [0, 0] : kind === "plate" ? apart.plates : apart.bowls;
  const under =
    kind === "bowl" && apart === undefined ? counts.plate * stepOf(options, "plate", counts) : 0;
  const { x: dx, z: dz } = pose(index, options.dirty);
  return [x + dx, under + index * stepOf(options, kind, counts), z + dz];
}

/** One geometry of all the pieces, each moved, turned and tinted. */
function join(pieces: readonly Piece[]): BufferGeometry {
  const total = pieces.reduce((sum, p) => sum + p.geometry.getAttribute("position").count, 0);
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const color = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let start = 0;
  for (const { geometry, at, yaw, tint } of pieces) {
    const from = (name: string): TypedArray => geometry.getAttribute(name).array as TypedArray;
    const [p, n, c] = [from("position"), from("normal"), from("color")];
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    for (let i = 0; i < p.length; i += 3) {
      const px = p[i] ?? 0;
      const pz = p[i + 2] ?? 0;
      const nx = n[i] ?? 0;
      const nz = n[i + 2] ?? 0;
      const to = start * 3 + i;
      position[to] = px * cos + pz * sin + at[0];
      position[to + 1] = (p[i + 1] ?? 0) + at[1];
      position[to + 2] = pz * cos - px * sin + at[2];
      normal[to] = nx * cos + nz * sin;
      normal[to + 1] = n[i + 1] ?? 0;
      normal[to + 2] = nz * cos - nx * sin;
      for (let k = 0; k < 3; k += 1) color[to + k] = (c[i + k] ?? 0) * tint;
    }
    uv.set(from("uv"), start * 2);
    start += p.length / 3;
  }
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(position, 3));
  out.setAttribute("normal", new BufferAttribute(normal, 3));
  out.setAttribute("uv", new BufferAttribute(uv, 2));
  out.setAttribute("color", new BufferAttribute(color, 3));
  return out;
}

/** The outline directions of the pieces, once per geometry of a piece. */
const PIECE_DIRECTIONS = new WeakMap<BufferGeometry, ArrayLike<number>>();
function directionsOf(piece: BufferGeometry): ArrayLike<number> {
  let directions = PIECE_DIRECTIONS.get(piece);
  if (directions === undefined) {
    directions = buildSmoothHull(piece).getAttribute("aSmooth").array;
    PIECE_DIRECTIONS.set(piece, directions);
  }
  return directions;
}

/** The outline directions of a joined pile: those of its pieces, turned as they are. */
function joinDirections(pieces: readonly Piece[]): Float32Array {
  const parts = pieces.map((p) => directionsOf(p.geometry));
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let start = 0;
  parts.forEach((d, piece) => {
    const yaw = pieces[piece]?.yaw ?? 0;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    for (let i = 0; i < d.length; i += 3) {
      const x = d[i] ?? 0;
      const z = d[i + 2] ?? 0;
      out[start + i] = x * cos + z * sin;
      out[start + i + 1] = d[i + 1] ?? 0;
      out[start + i + 2] = z * cos - x * sin;
    }
    start += d.length;
  });
  return out;
}

/** The dishes of one kind: only the rims of those below, the top one whole. */
function piecesOf(
  make: Make,
  kind: ContainerId,
  counts: DishCounts,
  top: typeof wholeDish = wholeDish,
): Piece[] {
  const count = counts[kind];
  const { kit, options, lacquer } = make;
  const { dirty } = options;
  const full = top(make, kind);
  const rim =
    kind === "plate"
      ? plateRimGeometry(kit, dirty)
      : lacquer
        ? lacquerRimGeometry(kit, dirty)
        : bowlRimGeometry(kit, dirty);
  return Array.from({ length: count }, (_, i) => ({
    geometry: i === count - 1 ? full : rim,
    at: footOf(options, kind, i, counts),
    yaw: pose(i, dirty).yaw,
    tint: (count - 1 - i) % 2 === 1 ? ODD_TINT : 1,
  }));
}

/** The whole dish of a kind: the top one of a pile. */
function wholeDish({ kit, options, lacquer }: Make, kind: ContainerId): BufferGeometry {
  if (kind === "plate") return plateGeometry(kit, options.dirty);
  return lacquer ? lacquerBowlGeometry(kit, options.dirty) : bowlGeometry(kit, options.dirty);
}

/** The camera looks down so steeply that it never sees a face of a dish that looks further down than this. */
const UNSEEN_NORMAL = -0.6;
/**
 * How far below the foot of a bowl the point of the cone is that stands in for its underside: so deep that the cone runs
 * below the inside of the bowl, which it would shade, and so shallow that the camera does not see it either.
 */
const CONE_DEPTH = 0.1;

/**
 * The top bowl of a pile with a plain cone in place of the faces under it that no one sees: while a dish is on its way
 * there are two whole ones in place of one, and the frame of the largest kitchen has few triangles to spare. The cone is
 * there for the shadow, which is drawn from the faces turned away from the light. A plate keeps its underside.
 */
function dishFromAbove(make: Make, kind: ContainerId): BufferGeometry {
  const whole = wholeDish(make, kind);
  if (kind === "plate") return whole;
  const id = `stack:above:${make.lacquer ? "lacquer" : "bowl"}:${String(make.options.dirty)}`;
  return make.kit.geometries.get(id, () => {
    const [p, n] = [whole.getAttribute("position"), whole.getAttribute("normal")];
    const [keep, cut]: [number[], number[]] = [[], []];
    for (let i = 0; i < p.count; i += 3) {
      const down = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
      (down > UNSEEN_NORMAL ? keep : cut).push(i, i + 1, i + 2);
    }
    // Round the edge of the hole, its widest circle: each face there gives its outer side and one corner to the cone.
    const reach = (v: number) => Math.hypot(p.getX(v), p.getZ(v));
    const edge = Math.max(...cut.map(reach)) - 1e-4;
    const points: number[] = [];
    for (let i = 0; i < cut.length; i += 3) {
      const face = cut.slice(i, i + 3);
      const inner = face.filter((v) => reach(v) < edge);
      if (inner.length !== 1) continue;
      points.push(keep.length + face.indexOf(inner[0]!));
      keep.push(...face);
    }
    const out = new BufferGeometry();
    for (const name of ["position", "normal", "uv", "color"]) {
      const from = whole.getAttribute(name);
      const size = from.itemSize;
      const data = keep.flatMap((v) => Array.from(from.array.slice(v * size, (v + 1) * size)));
      out.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    }
    for (const v of points) out.getAttribute("position").setXYZ(v, 0, -CONE_DEPTH, 0);
    return out;
  });
}

/** The geometry of a make with so many dishes (at least one), from the kit's cache. */
function pileGeometry(make: Make, plates: number, bowls: number): BufferGeometry {
  const { dirty, apart, steps } = make.options;
  const counts = { plate: plates, bowl: bowls };
  const id = [
    "stack",
    dirty ? "dirty" : "clean",
    ...(make.lacquer ? ["lacquer"] : []),
    ...(apart === undefined ? [] : [apart.plates.join(","), apart.bowls.join(",")]),
    ...(steps === undefined ? [] : [`${steps.plate},${steps.bowl}`]),
    `${plates}+${bowls}`,
  ].join(":");
  const pieces = (): Piece[] => [
    ...piecesOf(make, "plate", counts),
    ...piecesOf(make, "bowl", counts),
  ];
  const geometry = make.kit.geometries.get(id, () => join(pieces()));
  if (!MAKE_OF.has(geometry)) {
    MAKE_OF.set(geometry, make);
    provideDirections(geometry, () => joinDirections(pieces()));
  }
  return geometry;
}

function pileOf(object: Object3D): Mesh | null {
  const stack = object.getObjectByName(STACK);
  return stack instanceof Mesh && stack.userData["stack"] !== undefined ? stack : null;
}
/** A dish on its way to a pile: the pile's own geometry with that dish as its last piece. */
interface Arrival {
  readonly kind: ContainerId;
  readonly geometry: BufferGeometry;
  readonly dish: BufferGeometry;
}
const ARRIVALS = new WeakMap<Mesh, Arrival>();
const arrivalPoint = new Vector3();

const infoOf = (stack: Mesh): StackInfo => stack.userData["stack"] as StackInfo;

/** How many of a kind to draw: whole, not below 0, not above what the pile holds. */
const shown = (wanted: number, most: number): number =>
  Math.max(0, Math.min(Math.floor(Number.isFinite(wanted) ? wanted : 0), most));

function show(stack: Mesh, make: Make, plates: number, bowls: number): void {
  ARRIVALS.get(stack)?.geometry.dispose();
  ARRIVALS.delete(stack);
  stack.userData["stack"] = { ...infoOf(stack), plates, bowls };
  stack.visible = plates + bowls > 0;
  // An empty pile is hidden and keeps the geometry it had.
  if (stack.visible) stack.geometry = pileGeometry(make, plates, bowls);
}

/**
 * A pile of plates and bowls, drawn in one call: a mesh named "stack", marked dynamic and empty at first (fill it with
 * setStackCounts), standing on its own origin. Each dish shows a bright rim over a dark gap and lies a little askew;
 * dirty ones lie further out of line. Only the top dish of a kind is a whole one: of the others the rim shows.
 */
export function createPile(kit: RendererKit, options: PileOptions): Mesh {
  const make: Make = { kit, options, lacquer: false };
  const { dirty, plates: maxPlates, bowls: maxBowls } = options;
  const first = pileGeometry(make, maxPlates > 0 ? 1 : 0, maxPlates > 0 ? 0 : 1);
  const mesh = new Mesh(first, dirty ? kit.materials.matte : kit.materials.glossy);
  mesh.name = STACK;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.userData["stack"] = { plates: 0, bowls: 0, maxPlates, maxBowls } satisfies StackInfo;
  markDynamic(mesh);
  return mesh;
}

/** Turns the bowls of a pile, clean or dirty, into the dark bowls of ramen. A no-op on models without a pile. */
export function darkenStackedBowls(object: Object3D, kit: RendererKit): void {
  const stack = pileOf(object);
  const make = stack === null ? undefined : MAKE_OF.get(stack.geometry);
  if (stack === null || make === undefined || infoOf(stack).maxBowls === 0) return;
  const { plates, bowls } = infoOf(stack);
  const dark: Make = { ...make, kit, lacquer: true };
  stack.geometry = pileGeometry(dark, plates, plates + bowls > 0 ? bowls : 1);
}

/** Shows so many plates and bowls (capped at what the pile holds). A no-op on models without a pile. */
export function setStackCounts(
  object: Object3D,
  counts: { readonly plates: number; readonly bowls: number },
): void {
  const stack = pileOf(object);
  const make = stack === null ? undefined : MAKE_OF.get(stack.geometry);
  if (stack === null || make === undefined) return;
  const info = infoOf(stack);
  const plates = shown(counts.plates, info.maxPlates);
  const bowls = shown(counts.bowls, info.maxBowls);
  if (plates !== info.plates || bowls !== info.bowls) show(stack, make, plates, bowls);
}

/**
 * Draws one more dish on its way to a model's pile, its foot at the world point `at`; null when there is none any more.
 * It is part of the pile's one mesh, in the pile's own scale, so it costs no draw call and no shader. The counts do not
 * include it: set them when it has landed (that takes it away as well). A no-op on models without a pile.
 */
export function setArrivingDish(
  object: Object3D,
  arriving: { readonly kind: ContainerId; readonly at: Vector3 } | null,
): void {
  const stack = pileOf(object);
  const make = stack === null ? undefined : MAKE_OF.get(stack.geometry);
  if (stack === null || make === undefined) return;
  const { plates, bowls } = infoOf(stack);
  let arrival = ARRIVALS.get(stack);
  if (arriving === null) {
    if (arrival !== undefined) show(stack, make, plates, bowls);
    return;
  }
  if (arrival?.kind !== arriving.kind) {
    const counts = { plate: plates, bowl: bowls };
    const dish = dishFromAbove(make, arriving.kind);
    const geometry = join([
      ...piecesOf(make, "plate", counts, dishFromAbove),
      ...piecesOf(make, "bowl", counts, dishFromAbove),
      { geometry: dish, at: [0, 0, 0], yaw: 0, tint: 1 },
    ]);
    (geometry.getAttribute("position") as BufferAttribute).setUsage(DynamicDrawUsage);
    // Wide enough for the whole way: it must not be left out for being where it was.
    geometry.boundingSphere = new Sphere(new Vector3(), ARRIVAL_REACH);
    MAKE_OF.set(geometry, make);
    ARRIVALS.get(stack)?.geometry.dispose();
    arrival = { kind: arriving.kind, geometry, dish };
    ARRIVALS.set(stack, arrival);
    stack.geometry = geometry;
    stack.visible = true;
  }
  stack.updateWorldMatrix(true, false);
  const { x, y, z } = stack.worldToLocal(arrivalPoint.copy(arriving.at));
  const position = arrival.geometry.getAttribute("position") as BufferAttribute;
  const from = arrival.dish.getAttribute("position").array;
  const start = position.array.length - from.length;
  for (let i = 0; i < from.length; i += 3) {
    position.array[start + i] = (from[i] ?? 0) + x;
    position.array[start + i + 1] = (from[i + 1] ?? 0) + y;
    position.array[start + i + 2] = (from[i + 2] ?? 0) + z;
  }
  position.needsUpdate = true;
}

/** How many plates and bowls a model shows; null for a model without a pile. */
export function getStackCounts(object: Object3D): { plates: number; bowls: number } | null {
  const stack = pileOf(object);
  if (stack === null) return null;
  const { plates, bowls } = infoOf(stack);
  return { plates, bowls };
}

/**
 * The world point on which the next plate or bowl of a model's pile would rest: where a dish on its way there lands,
 * and how high the pile is now. Null for a model without a pile.
 */
export function stackPoint(
  object: Object3D,
  kind: ContainerId,
  out: Vector3 = new Vector3(),
): Vector3 | null {
  const stack = pileOf(object);
  const make = stack === null ? undefined : MAKE_OF.get(stack.geometry);
  if (stack === null || make === undefined) return null;
  const { plates, bowls } = infoOf(stack);
  stack.updateWorldMatrix(true, false);
  const counts = { plate: plates, bowl: bowls };
  // Where it lies once it counts: a high pile packs closer for it.
  const foot = footOf(make.options, kind, counts[kind], { ...counts, [kind]: counts[kind] + 1 });
  return out.set(...foot).applyMatrix4(stack.matrixWorld);
}
