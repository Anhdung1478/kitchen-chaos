import { Box3, InstancedMesh, Matrix4, Mesh, type Object3D } from "three";
import { expect } from "vitest";
import type { LevelLayout } from "../types.js";

/** Above the tallest wall and chef: dressing that overhangs the play area must clear this. */
const CLEAR_HEIGHT = 1.4;
/** Ground-level dressing (the water plane, an apron) may lie in the play area at or below this. */
const GROUND = 0.001;

function boxesOf(mesh: Mesh): Box3[] {
  const geometry = mesh.geometry;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const local = geometry.boundingBox;
  if (local === null) return [];
  if (!(mesh instanceof InstancedMesh)) return [local.clone().applyMatrix4(mesh.matrixWorld)];
  const instance = new Matrix4();
  const boxes: Box3[] = [];
  for (let i = 0; i < mesh.count; i += 1) {
    mesh.getMatrixAt(i, instance);
    boxes.push(local.clone().applyMatrix4(instance.premultiply(mesh.matrixWorld)));
  }
  return boxes;
}

/** Cells whose xz-rectangle the box overlaps with a positive area. */
function overlappedCells(box: Box3, layout: LevelLayout): [number, number][] {
  const cells: [number, number][] = [];
  const x0 = Math.max(0, Math.floor(box.min.x));
  const x1 = Math.min(layout.width - 1, Math.ceil(box.max.x) - 1);
  const y0 = Math.max(0, Math.floor(box.min.z));
  const y1 = Math.min(layout.height - 1, Math.ceil(box.max.z) - 1);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (box.max.x > x && box.min.x < x + 1 && box.max.z > y && box.min.z < y + 1)
        cells.push([x, y]);
    }
  }
  return cells;
}

/**
 * Test helper for the environments: every mesh of `env` (every instance of an InstancedMesh) whose world box overlaps a
 * non-wall grid cell must float clear above it (min y ≥ 1.4) or lie flat at ground level (max y ≤ 0.001). Meshes
 * outside the grid rectangle, and over walls only, are free.
 */
export function expectEnvRespectsGrid(env: Object3D, layout: LevelLayout): void {
  env.updateWorldMatrix(true, true);
  env.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    for (const box of boxesOf(object)) {
      if (box.min.y >= CLEAR_HEIGHT || box.max.y <= GROUND) continue;
      for (const [x, y] of overlappedCells(box, layout)) {
        const tile = layout.tiles[y * layout.width + x];
        expect(
          tile,
          `env mesh "${object.name}" (y ${box.min.y.toFixed(3)} to ${box.max.y.toFixed(3)}) intrudes on cell (${x}, ${y})`,
        ).toBe("wall");
      }
    }
  });
}
