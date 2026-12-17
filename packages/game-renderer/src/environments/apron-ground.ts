import { Color, Mesh, PlaneGeometry, type BufferGeometry } from "three";
import { normalizeGeometry } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { THEMES } from "../style/palette.js";
import type { LevelLayout } from "../types.js";

/**
 * The apron ground: how far it reaches past the grid, where it lies, and how dark its edge gets. Under the grid it takes
 * the floor's side colour (blending from the middle of the wall ring to its inner edge), so the gaps between
 * floor slabs read as grout, not as the outside showing through.
 */
export const APRON = {
  margin: 8,
  y: -0.05,
  edgeShade: 0.8,
  segments: [28, 20],
  seam: { from: 0.5, to: 1 },
} as const;

const smoothstep = (lo: number, hi: number, v: number): number => {
  const t = Math.min(Math.max((v - lo) / (hi - lo), 0), 1);
  return t * t * (3 - 2 * t);
};

function apronGeometry(layout: LevelLayout): BufferGeometry {
  const { width, height, levelId } = layout;
  const spanX = width + 2 * APRON.margin;
  const spanZ = height + 2 * APRON.margin;
  const plane = new PlaneGeometry(spanX, spanZ, APRON.segments[0], APRON.segments[1]);
  plane.rotateX(-Math.PI / 2);
  plane.translate(width / 2, APRON.y, height / 2);
  const g = normalizeGeometry(plane);
  plane.dispose();
  const base = new Color(THEMES[levelId].ground);
  const grout = new Color(THEMES[levelId].floorSide);
  const pos = g.getAttribute("position");
  const colors = g.getAttribute("color");
  for (let i = 0; i < pos.count; i += 1) {
    const nx = (pos.getX(i) - width / 2) / (spanX / 2);
    const nz = (pos.getZ(i) - height / 2) / (spanZ / 2);
    const shade = 1 - (1 - APRON.edgeShade) * smoothstep(0.3, 1, Math.hypot(nx, nz));
    // How far inside the grid the vertex lies, in cells from its nearest edge (negative outside).
    const inside = Math.min(pos.getX(i), width - pos.getX(i), pos.getZ(i), height - pos.getZ(i));
    const t = smoothstep(APRON.seam.from, APRON.seam.to, inside);
    colors.setXYZ(
      i,
      base.r * shade + (grout.r - base.r * shade) * t,
      base.g * shade + (grout.g - base.g * shade) * t,
      base.b * shade + (grout.b - base.b * shade) * t,
    );
  }
  colors.needsUpdate = true;
  return g;
}

/** The ground plane around and under the grid (cached geometry, so the kit disposes it). */
export function apronGround(kit: RendererKit, layout: LevelLayout): Mesh {
  const geometry = kit.geometries.get(
    `env:apron|${layout.levelId}|${layout.width}x${layout.height}`,
    () => apronGeometry(layout),
  );
  const mesh = new Mesh(geometry, kit.materials.matte);
  mesh.name = "env-ground";
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
