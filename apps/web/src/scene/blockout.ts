// The blockout kitchen: flat-coloured boxes in the map colours, one InstancedMesh per kind, so the
// whole level is a handful of draw calls. The real kitchen scene (renderer buildLevel) replaces it
// in Task 17.
import type { LevelRuntime } from "@kc/game-core";
import { DIMENSIONS } from "@kc/game-renderer";
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
} from "three";
import { MAP_COLORS, MAP_FALLBACK_COLOR } from "../ui/theme";

const FLOOR_THICKNESS = 0.1;
const WATER_TOP = -0.15;
const WATER_THICKNESS = 0.05;
const PLANK_THICKNESS = 0.08;

/** One box in the level: its tile and its vertical extent. */
interface BoxSpec {
  tx: number;
  ty: number;
  bottom: number;
  height: number;
  footprint: number;
}

const matrix = new Matrix4();

function colour(key: string): Color {
  return new Color(MAP_COLORS[key] ?? MAP_FALLBACK_COLOR);
}

function instanced(name: string, colourKey: string, boxes: readonly BoxSpec[]): InstancedMesh {
  const mesh = new InstancedMesh(
    new BoxGeometry(1, 1, 1),
    new MeshStandardMaterial({ color: colour(colourKey), roughness: 0.85 }),
    boxes.length,
  );
  mesh.name = name;
  boxes.forEach((b, i) => {
    matrix.makeScale(b.footprint, b.height, b.footprint);
    matrix.setPosition(b.tx + 0.5, b.bottom + b.height / 2, b.ty + 0.5);
    mesh.setMatrixAt(i, matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The back row's walls are tall, the front row's low (so they hide nothing), the rest in between. */
function wallHeight(ty: number, levelHeight: number): number {
  if (ty === 0) return DIMENSIONS.wallHeight.back;
  if (ty === levelHeight - 1) return DIMENSIONS.wallHeight.front;
  return DIMENSIONS.wallHeight.side;
}

/** Instanced floor, walls, water, gangplank and one box per station (one mesh per station type). */
export function buildBlockoutLevel(level: LevelRuntime): Group {
  const floor: BoxSpec[] = [];
  const walls: BoxSpec[] = [];
  const water: BoxSpec[] = [];
  const planks: BoxSpec[] = [];
  const road: BoxSpec[] = [];
  const gates: BoxSpec[] = [];
  const turning: BoxSpec[] = [];
  for (let ty = 0; ty < level.height; ty++) {
    for (let tx = 0; tx < level.width; tx++) {
      const tile = level.tiles[ty * level.width + tx];
      if (tile === "floor") {
        floor.push({ tx, ty, bottom: -FLOOR_THICKNESS, height: FLOOR_THICKNESS, footprint: 1 });
      } else if (tile === "wall") {
        walls.push({ tx, ty, bottom: 0, height: wallHeight(ty, level.height), footprint: 1 });
      } else if (tile === "water") {
        water.push({
          tx,
          ty,
          bottom: WATER_TOP - WATER_THICKNESS,
          height: WATER_THICKNESS,
          footprint: 1,
        });
      } else if (tile === "gangplank") {
        planks.push({ tx, ty, bottom: -PLANK_THICKNESS, height: PLANK_THICKNESS, footprint: 0.9 });
      } else if (tile === "road") {
        road.push({ tx, ty, bottom: -FLOOR_THICKNESS, height: FLOOR_THICKNESS, footprint: 1 });
      } else if (tile === "gate") {
        gates.push({ tx, ty, bottom: 0, height: DIMENSIONS.wallHeight.front, footprint: 1 });
      } else if (tile === "plank") {
        turning.push({ tx, ty, bottom: -PLANK_THICKNESS, height: PLANK_THICKNESS, footprint: 0.9 });
      }
    }
  }

  const stationsByType = new Map<string, BoxSpec[]>();
  for (const s of level.stations) {
    const list = stationsByType.get(s.type) ?? [];
    list.push({
      tx: s.x,
      ty: s.y,
      bottom: 0,
      height: DIMENSIONS.counterTop,
      footprint: DIMENSIONS.stationFootprint,
    });
    stationsByType.set(s.type, list);
  }

  const root = new Group();
  root.name = "blockout-level";
  root.add(instanced("floor", "floor", floor));
  root.add(instanced("walls", "wall", walls));
  if (water.length > 0) root.add(instanced("water", "water", water));
  if (planks.length > 0) root.add(instanced("gangplank", "gangplank", planks));
  if (road.length > 0) root.add(instanced("road", "road", road));
  if (gates.length > 0) root.add(instanced("gates", "gate", gates));
  if (turning.length > 0) root.add(instanced("turning-planks", "plank", turning));
  for (const [type, boxes] of stationsByType) root.add(instanced(`station:${type}`, type, boxes));
  return root;
}

/** Disposes every geometry, material and instance buffer under `root` (the GPU side of it). */
export function disposeObjectTree(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) m.dispose();
    if (o instanceof InstancedMesh) o.dispose();
  });
}
