import { InstancedMesh, Matrix4 } from "three";
import { bakeParts } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { instancedMaterial } from "../../materials.js";
import { markDynamic } from "../../meta.js";
import type { LevelLayout } from "../../types.js";
import { COLORS } from "./palette.js";
import { ringPlan } from "./ring.js";
import { lump } from "./rocks.js";

/** The loose stones on the wall: their radius, how high they hop at full rumble on each side, hops per second. */
export const STONES = {
  radius: 0.17,
  hop: { back: 0.42, front: 0.12, left: 0.42, right: 0.42 },
  hz: 3.2,
} as const;

const MATRIX = new Matrix4();

/** A stone: its middle at rest, its size and turn, the height of its hop and where in the hop it is at time 0. */
export interface StoneSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
  readonly turn: number;
  readonly hop: number;
  readonly phase: number;
}

export function stoneSpots(layout: LevelLayout): StoneSpot[] {
  return ringPlan(layout).stones.map(({ x, z, top, side }, i) => {
    const size = STONES.radius * (0.8 + 0.4 * ((i * 0.618) % 1));
    return {
      x: x + 0.16 * Math.sin(i * 5.1),
      y: top - 0.02 + size * 0.6,
      z: z + 0.05,
      size,
      turn: i * 2.4,
      hop: STONES.hop[side],
      phase: i * 0.382,
    };
  });
}

/** "env-stones": pale loose stones on the wall round the kitchen, at rest. movers.ts makes them hop. */
export function createStones(kit: RendererKit, layout: LevelLayout): InstancedMesh {
  const spots = stoneSpots(layout);
  const mesh = new InstancedMesh(
    kit.geometries.get("env:volcano-rim|stone", () =>
      bakeParts([{ shape: { kind: "geometry", geometry: lump(7) }, color: COLORS.stone }]),
    ),
    instancedMaterial(kit.materials, kit.materials.matte),
    Math.max(spots.length, 1),
  );
  mesh.name = "env-stones";
  mesh.count = spots.length;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // They move a little: no bounding sphere to keep up to date.
  mesh.frustumCulled = false;
  markDynamic(mesh);
  placeStones(mesh, spots, 0, 0);
  return mesh;
}

/** Puts every stone where it is at `time` (seconds), hopping `rumble` (0 to 1) of its height. Allocates nothing. */
export function placeStones(
  mesh: InstancedMesh,
  spots: readonly StoneSpot[],
  rumble: number,
  time: number,
): void {
  for (let i = 0; i < spots.length; i += 1) {
    const s = spots[i];
    if (s === undefined) continue;
    const up = rumble * s.hop * Math.abs(Math.sin(Math.PI * (STONES.hz * time + s.phase)));
    MATRIX.makeRotationY(s.turn + up * 2);
    const e = MATRIX.elements;
    for (let k = 0; k < 12; k += 1) e[k] = (e[k] ?? 0) * s.size;
    MATRIX.setPosition(s.x, s.y + up, s.z);
    mesh.setMatrixAt(i, MATRIX);
  }
  mesh.instanceMatrix.needsUpdate = true;
}
