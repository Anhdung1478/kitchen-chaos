import {
  Box3,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Points,
  Vector3,
  type BufferGeometry,
  type Object3D,
} from "three";
import { triangleCount } from "../geometry.js";
import type { LevelTheme } from "../keys.js";
import type { RendererKit } from "../kit.js";
import { instancedMaterial } from "../materials.js";
import { getModelMeta, isDynamic, setModelMeta } from "../meta.js";
import type { ModelVariant } from "../registry.js";
import { createLightPools, type LightPool } from "../overlays/light-pool.js";
import type { MoversFactory } from "../scene/theme-movers.js";
import { floorGeometry, setGangplankState, THEME_SHAPES, wallGeometry } from "../stations/tiles.js";
import { THEMES } from "../style/palette.js";
import { DEFAULT_ANCHORS } from "../style/proportions.js";
import type {
  CarPose,
  EruptionPose,
  LevelLayout,
  LevelStationLayout,
  PlankPose,
  Vec3,
  WalkerPose,
} from "../types.js";
import { busyStreetPools } from "./busy-street/env.js";
import { createBusyStreetMovers } from "./busy-street/movers.js";
import { releaseAttached } from "./env-lifecycle.js";
import { facingYaw, gateYaw, inferFacing, laneAt } from "./facing.js";
import { floatingPools } from "./floating-restaurant/light-pools.js";
import type { IsBurning } from "./lamps.js";
import { mergeStatic } from "./merge-static.js";
import { nightMarketPools } from "./night-market/light-pools.js";
import { skyBalloonsPools } from "./sky-balloons/env.js";
import { createSkyBalloonsMovers } from "./sky-balloons/movers.js";
import { starterPools } from "./starter-kitchen/light-pools.js";
import { volcanoRimPools } from "./volcano-rim/env.js";
import { createVolcanoRimMovers } from "./volcano-rim/movers.js";
import { isWaterPlane } from "./water-plane.js";

export interface LevelView {
  readonly root: Group;
  readonly layout: LevelLayout;
  /**
   * The grid, walls included: for camera and shadow fitting (the environment is left out). One shared, mutable Box3:
   * clone it before changing it.
   */
  readonly bounds: Box3;
  /** The station's dynamic handle: pass to setStackCounts / setHeatActive. Carries the station's ModelMeta (anchors). */
  station(id: number): Object3D;
  /**
   * The full station model at its world transform, not in the scene: give it to TargetHighlight. Made on first use and
   * cached. It shows the model's default state (a stack station holds its starting plates or bowls): call
   * `setStackCounts(proxy, counts)` before outlining a stack. Its transform is frozen when it is made, so place the
   * root before asking for proxies.
   */
  stationProxy(id: number): Object3D;
  /** World point where an item placed on the station sits. */
  itemAnchor(id: number, out?: Vector3): Vector3;
  /** World point of the progress ring above the station. */
  ringAnchor(id: number, out?: Vector3): Vector3;
  /** No-op without a gangplank. */
  setGangplank(extension: number, warning: boolean): void;
  /*
   * What moves in a level. Each method can be called every frame, allocates nothing, shows exactly what it is given
   * (the rest is hidden) and does nothing in a level without the thing.
   */
  setWalkers(poses: readonly WalkerPose[]): void;
  setCars(poses: readonly CarPose[]): void;
  /** One flag per lane of `layout.lanes`. */
  setCarWarnings(lit: readonly boolean[]): void;
  /** In the order of `layout.planks`. */
  setPlanks(poses: readonly PlankPose[]): void;
  setEruption(pose: EruptionPose): void;
  /**
   * The static scenery measured when the level is built: floor, walls, stations and the whole environment (its merged
   * meshes and its live parts). Station handles, gangplanks, what moves and a water plane are excluded (they are
   * budgeted separately).
   */
  readonly stats: { readonly drawCalls: number; readonly triangles: number };
  dispose(): void;
}

/** The light of each kitchen's lamps; none in the test kitchen. */
const LIGHT_POOLS: Partial<
  Record<LevelTheme, (layout: LevelLayout, isBurning: IsBurning) => LightPool[]>
> = {
  "starter-kitchen": starterPools,
  "night-market": nightMarketPools,
  "floating-restaurant": floatingPools,
  "busy-street": busyStreetPools,
  "sky-balloons": skyBalloonsPools,
  "volcano-rim": volcanoRimPools,
};

/** What moves in each theme's kitchens. */
const MOVERS: Partial<Record<LevelTheme, MoversFactory>> = {
  "busy-street": createBusyStreetMovers,
  "sky-balloons": createSkyBalloonsMovers,
  "volcano-rim": createVolcanoRimMovers,
};

/** Centre of grid cell (x, y) at floor height. */
export function tileToWorld(x: number, y: number, out: Vector3 = new Vector3()): Vector3 {
  return out.set(x + 0.5, 0, y + 0.5);
}

/**
 * Visible draw calls and triangles under `object`: meshes (an instanced one only while it draws an instance, every
 * instance counted) and points. The one mesh marked with `markWaterPlane` is left out (itself only, not its children).
 */
function liveSceneryStats(object: Object3D): { drawCalls: number; triangles: number } {
  let drawCalls = 0;
  let triangles = 0;
  const walk = (o: Object3D): void => {
    if (!o.visible) return;
    if (o instanceof InstancedMesh) {
      drawCalls += o.count > 0 ? 1 : 0;
      triangles += triangleCount(o.geometry) * o.count;
    } else if (o instanceof Mesh && !isWaterPlane(o)) {
      drawCalls += 1;
      triangles += triangleCount(o.geometry);
    } else if (o instanceof Points) {
      drawCalls += 1;
    }
    for (const child of o.children) walk(child);
  };
  walk(object);
  return { drawCalls, triangles };
}

/**
 * Moves every part of `model` that cannot be merged (dynamic subtrees, instanced meshes, points) into `live`, keeping
 * its pose relative to the model root. `live` takes the model's transform afterwards, so call this while the model
 * root still has the identity transform.
 */
function detachLive(model: Object3D, live: Object3D): void {
  model.updateWorldMatrix(false, true);
  const found: Object3D[] = [];
  const walk = (o: Object3D): void => {
    if (o !== model && (isDynamic(o) || o instanceof InstancedMesh || o instanceof Points)) {
      found.push(o);
      return;
    }
    for (const child of o.children) walk(child);
  };
  walk(model);
  for (const part of found) {
    part.matrixWorld.decompose(part.position, part.quaternion, part.scale);
    live.add(part);
  }
}

function floorInstances(
  kit: RendererKit,
  layout: LevelLayout,
  cells: readonly (readonly [number, number])[],
  alternate: boolean,
): InstancedMesh {
  const geometry = floorGeometry(kit, layout.theme, alternate);
  const mesh = new InstancedMesh(
    geometry,
    instancedMaterial(kit.materials, kit.materials.matte),
    Math.max(cells.length, 1),
  );
  mesh.name = alternate ? "floor-b" : "floor-a";
  const m = new Matrix4();
  cells.forEach(([x, y], i) => mesh.setMatrixAt(i, m.makeTranslation(x + 0.5, 0, y + 0.5)));
  mesh.count = cells.length;
  mesh.visible = cells.length > 0;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * A front railing hides the station behind it unless it is low. A platform above water or a drop may end before the
 * last row: its last row of walls has the drop below, and a platform or more wall beside or above it (a side column
 * that ends there keeps its height).
 */
function isFrontRailing(layout: LevelLayout, x: number, y: number): boolean {
  const at = (cx: number, cy: number) =>
    cx < 0 || cx >= layout.width ? "water" : layout.tiles[cy * layout.width + cx];
  if (at(x, y + 1) !== "water") return false;
  return at(x, y - 1) !== "wall" || at(x - 1, y) === "wall" || at(x + 1, y) === "wall";
}

function wallHeight(layout: LevelLayout, x: number, y: number): number {
  const { walls, floorKind } = THEME_SHAPES[layout.theme];
  if (y === 0) return walls.back;
  if (y === layout.height - 1) return walls.front;
  return floorKind === "deck" && isFrontRailing(layout, x, y) ? walls.front : walls.side;
}

function stationVariant(layout: LevelLayout, s: LevelStationLayout): ModelVariant {
  return s.ingredient !== undefined
    ? { theme: layout.theme, ingredient: s.ingredient }
    : { theme: layout.theme };
}

/**
 * Builds a level as one scene: (a) a checker floor of two instanced meshes, (b) walls tall at the back and low at the
 * front, (c) every station facing the floor, its live parts in a handle per station, (d) water quads (only where the
 * surroundings are ground: else the environment draws the water, sky or lava), (e) live gangplanks, (f) the level's environment; the
 * static meshes of (b), (c), (d) and (f) are merged into one mesh per material. Road, gate and plank cells are drawn
 * by their tile models; a gate at a car lane's end is road. What moves (the theme's movers) stays apart. Owned by the kit: kit.dispose()
 * disposes it if the caller has not.
 */
export function buildLevel(kit: RendererKit, layout: LevelLayout): LevelView {
  const { width, height, theme } = layout;
  if (layout.tiles.length !== width * height) {
    throw new Error(`buildLevel: ${layout.tiles.length} tiles for a ${width} x ${height} grid`);
  }
  const shape = THEME_SHAPES[theme];
  const deck = shape.floorKind === "deck";
  const root = new Group();
  root.name = `level:${theme}`;
  const staging = new Group();
  const tileAt = (x: number, y: number): string | undefined => layout.tiles[y * width + x];

  // (a) Floor.
  const checker: [number, number][][] = [[], []];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tile = tileAt(x, y);
      if (tile === "floor" || (deck && tile === "wall")) checker[(x + y) % 2]?.push([x, y]);
    }
  }
  const floors = [
    floorInstances(kit, layout, checker[0] ?? [], false),
    floorInstances(kit, layout, checker[1] ?? [], true),
  ];
  root.add(...floors);

  // (b) Walls, (d) water, (e) gangplanks.
  const gangplanks: Object3D[] = [];
  const live = new Group();
  live.name = "live";
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tile = tileAt(x, y);
      if (tile === "wall") {
        const wall = new Mesh(
          wallGeometry(kit, theme, wallHeight(layout, x, y)),
          kit.materials.matte,
        );
        tileToWorld(x, y, wall.position);
        staging.add(wall);
      } else if (tile === "water" && shape.surroundings === "ground") {
        const water = kit.registry.createSync("tile:water", { theme });
        tileToWorld(x, y, water.position);
        staging.add(water);
      } else if (tile === "road" || tile === "gate" || tile === "plank") {
        // A lane runs out through its gates: the road goes on there.
        const lane = tile === "plank" ? undefined : laneAt(layout, x, y);
        const key = tile === "gate" && lane !== undefined ? "tile:road" : `tile:${tile}`;
        const model = kit.registry.createSync(key, { theme });
        tileToWorld(x, y, model.position);
        if (key === "tile:road") model.rotation.y = lane?.axis === "y" ? Math.PI / 2 : 0;
        else if (tile === "gate") model.rotation.y = gateYaw(layout, x, y);
        staging.add(model);
      } else if (tile === "gangplank") {
        const plank = kit.registry.createSync("tile:gangplank", { theme });
        tileToWorld(x, y, plank.position);
        gangplanks.push(plank);
        live.add(plank);
      }
    }
  }

  // (c) Stations.
  const stations = new Group();
  stations.name = "stations";
  const handles = new Map<number, Object3D>();
  const byId = new Map<number, LevelStationLayout>();
  for (const s of layout.stations) {
    const model = kit.registry.createSync(`station:${s.type}`, stationVariant(layout, s));
    const handle = new Group();
    detachLive(model, handle);
    const meta = getModelMeta(model);
    if (meta !== null) setModelMeta(handle, meta);
    handle.name = `station-${s.id}`;
    handle.userData["stationId"] = s.id;
    tileToWorld(s.x, s.y, model.position);
    model.rotation.y = facingYaw(s.facing ?? inferFacing(layout, s.x, s.y));
    handle.position.copy(model.position);
    handle.rotation.copy(model.rotation);
    staging.add(model);
    stations.add(handle);
    handles.set(s.id, handle);
    byId.set(s.id, s);
  }

  // (f) Environment.
  const env = kit.registry.createSync(`env:${theme}`, { theme, layout });
  const envLive = new Group();
  envLive.name = "env-live";
  detachLive(env, envLive);
  staging.add(env);

  // (g) Merge.
  const merged = mergeStatic(staging);
  root.add(merged.group, stations, live, envLive);
  const mergedGeometries: BufferGeometry[] = merged.group.children.map((c) => (c as Mesh).geometry);

  const movers = MOVERS[theme]?.(kit, layout, envLive) ?? null;
  if (movers !== null) {
    movers.root.name = "movers";
    root.add(movers.root);
  }

  // (h) Lamp light, over everything built above.
  const heats = new Map<number, Object3D>();
  for (const [id, handle] of handles) {
    const heat = handle.getObjectByName("heat");
    if (heat !== undefined) heats.set(id, heat);
  }
  const poolList = LIGHT_POOLS[theme]?.(layout, (id) => heats.get(id)?.visible === true) ?? [];
  const pools =
    poolList.length > 0 ? createLightPools(kit, poolList, THEMES[theme].background) : null;
  if (pools !== null) root.add(pools.root);

  let floorCalls = 0;
  let floorTriangles = 0;
  for (const floor of floors) {
    if (!floor.visible) continue;
    floorCalls += 1;
    floorTriangles += triangleCount(floor);
  }
  // The environment's live parts (instanced scenery, lamps) are scenery too: they count towards the static budget.
  const envStats = liveSceneryStats(envLive);
  const stats = {
    drawCalls:
      merged.drawCalls + floorCalls + envStats.drawCalls + (pools?.root.children.length ?? 0),
    triangles: merged.triangles + floorTriangles + envStats.triangles,
  };

  const handleOf = (id: number): Object3D => {
    const handle = handles.get(id);
    if (handle === undefined) throw new Error(`LevelView: no station ${id} in ${theme}`);
    return handle;
  };
  const anchor = (id: number, which: "top" | "ring", out: Vector3): Vector3 => {
    const handle = handleOf(id);
    const fallback = DEFAULT_ANCHORS.station[which] as Vec3;
    const local = getModelMeta(handle)?.anchors[which] ?? fallback;
    handle.updateWorldMatrix(true, false);
    return out.set(local[0], local[1], local[2]).applyMatrix4(handle.matrixWorld);
  };
  const proxies = new Map<number, Object3D>();
  let disposed = false;

  const view: LevelView = {
    root,
    layout,
    bounds: new Box3(new Vector3(0, 0, 0), new Vector3(width, shape.walls.back, height)),
    station: handleOf,
    stationProxy(id) {
      const handle = handleOf(id);
      const cached = proxies.get(id);
      if (cached !== undefined) return cached;
      const s = byId.get(id) as LevelStationLayout;
      const proxy = kit.registry.createSync(`station:${s.type}`, stationVariant(layout, s));
      handle.updateWorldMatrix(true, false);
      proxy.matrix.copy(handle.matrixWorld);
      proxy.matrix.decompose(proxy.position, proxy.quaternion, proxy.scale);
      proxy.matrixAutoUpdate = false;
      proxy.updateMatrixWorld(true);
      proxies.set(id, proxy);
      return proxy;
    },
    itemAnchor: (id, out = new Vector3()) => anchor(id, "top", out),
    ringAnchor: (id, out = new Vector3()) => anchor(id, "ring", out),
    setGangplank(extension, warning) {
      for (const plank of gangplanks) setGangplankState(plank, extension, warning, kit.time.value);
    },
    setWalkers: (poses) => movers?.setWalkers?.(poses),
    setCars: (poses) => movers?.setCars?.(poses),
    setCarWarnings: (lit) => movers?.setCarWarnings?.(lit),
    setPlanks: (poses) => movers?.setPlanks?.(poses),
    setEruption: (pose) => movers?.setEruption?.(pose),
    stats,
    dispose() {
      if (disposed) return;
      disposed = true;
      untrack();
      pools?.dispose();
      movers?.dispose?.();
      // The environment's own resources (its animation, the water's shore texture) go with the level.
      releaseAttached(root);
      for (const g of mergedGeometries) g.dispose();
      const release = (o: Object3D): void => {
        if (o instanceof InstancedMesh) o.dispose();
      };
      root.traverse(release);
      for (const proxy of proxies.values()) proxy.traverse(release);
      proxies.clear();
      root.removeFromParent();
    },
  };
  const untrack = kit.own({ dispose: () => view.dispose() });
  return view;
}
