import {
  InstancedMesh,
  Mesh,
  Points,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { layoutFromAscii } from "../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../environments/fixtures";
import type { LevelTheme } from "../keys";
import type { LevelLayout } from "../types";

/** The layout of a level fixture. */
export function fixtureLayout(id: LevelTheme): LevelLayout {
  const fixture = LEVEL_FIXTURES[id];
  return layoutFromAscii(id, fixture.rows, fixture.crates);
}

/** Visible draw calls and triangles under `root`; every instance of an InstancedMesh counts, a drawless one does not. */
export function frameStats(root: Object3D): { drawCalls: number; triangles: number } {
  let drawCalls = 0;
  let triangles = 0;
  root.traverseVisible((o) => {
    if (o instanceof InstancedMesh) {
      if (o.count === 0) return;
      drawCalls += 1;
      triangles += trianglesOf(o.geometry) * o.count;
    } else if (o instanceof Mesh) {
      drawCalls += 1;
      triangles += trianglesOf(o.geometry);
    } else if (o instanceof Points) {
      drawCalls += 1;
    }
  });
  return { drawCalls, triangles };
}

function trianglesOf(g: BufferGeometry): number {
  return (g.index ? g.index.count : (g.getAttribute("position")?.count ?? 0)) / 3;
}

export interface Resources {
  readonly geometries: Set<BufferGeometry>;
  readonly materials: Set<Material>;
  readonly textures: Set<Texture>;
}

function isTexture(value: unknown): value is Texture {
  return typeof value === "object" && value !== null && (value as Texture).isTexture === true;
}

/** Adds every geometry, material and texture reachable from `root` (hidden objects included) to `into`. */
export function collectResources(root: Object3D, into: Resources): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh || o instanceof Points)) return;
    into.geometries.add(o.geometry);
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      into.materials.add(material);
      for (const value of Object.values(material)) if (isTexture(value)) into.textures.add(value);
      const uniforms: unknown = (material as { uniforms?: unknown }).uniforms;
      if (typeof uniforms === "object" && uniforms !== null) {
        for (const u of Object.values(uniforms as Record<string, { value?: unknown }>)) {
          if (isTexture(u.value)) into.textures.add(u.value);
        }
      }
    }
  });
}
