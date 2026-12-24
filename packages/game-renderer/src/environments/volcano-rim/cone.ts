import { Matrix4, Mesh, type BufferGeometry, type InstancedMesh } from "three";
import { bakeParts } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { markDynamic } from "../../meta.js";
import type { GlowSource } from "../../overlays/glow.js";
import { createPrng } from "../../prng.js";
import { mix } from "../../stations/shared.js";
import type { ColorValue, LevelLayout, Vec3 } from "../../types.js";
import { paintedFacets, quad } from "./facets.js";
import { LAVA } from "./lava.js";
import { COLORS } from "./palette.js";

/**
 * The volcano behind the kitchen. The camera frames little more than two tiles there, so it is a broad, low cone close
 * to the back wall: its crater still shows in the frame.
 */
export const CONE = {
  /** Its middle, tiles behind the grid, and its half width and half depth at the foot. */
  behind: 2.05,
  half: [4.4, 1.95],
  segments: 30,
  /** Rings from the foot to the rim and down into the crater: share of the half width, height. */
  rings: [
    [1, LAVA.y - 0.05],
    [0.86, 0.02],
    [0.7, 0.3],
    [0.55, 0.66],
    [0.42, 1.02],
    [0.33, 1.3],
    [0.27, 1.3],
    [0.21, 1.02],
  ],
  /** The ring that is the rim's outer edge. */
  rim: 5,
  /** Lava runs down the front in these segments (0 is the east, counting towards the camera). */
  streams: [5, 9],
} as const;

/** The crater's middle, where the glow swells. */
export const craterOf = (layout: LevelLayout): Vec3 => [layout.width / 2, 1.04, -CONE.behind];

/** Point `s` of ring `r`, round the cone's middle: jagged, the same every time. */
function ringPoints(): Vec3[][] {
  const next = createPrng(61);
  const { rings, half, segments, rim } = CONE;
  return rings.map(([share, y], r) =>
    Array.from({ length: segments }, (_, s): Vec3 => {
      const a = (s / segments) * Math.PI * 2;
      const rough = r > rim ? 0.03 : 0.09;
      const k = share * (1 + rough * (next() * 2 - 1));
      const lift = r === 0 ? 0 : (r > rim ? 0.04 : 0.14) * (next() - 0.5);
      return [half[0] * k * Math.cos(a), y + lift, half[1] * k * Math.sin(a)];
    }),
  );
}

/** The rock: red at the foot, ash grey round the rim, each facet a little lighter or darker than its neighbours. */
function mountain(): BufferGeometry {
  const next = createPrng(62);
  const rings = ringPoints();
  const { segments, rim } = CONE;
  const shade: readonly ColorValue[] = [
    COLORS.heat,
    COLORS.coneFoot,
    COLORS.coneBody,
    COLORS.coneBody,
    mix(COLORS.coneBody, COLORS.coneRim, 0.4),
    COLORS.coneRim,
    COLORS.coneRim,
    COLORS.crater,
  ];
  const points: Vec3[] = [];
  const colors: ColorValue[] = [];
  for (let r = 0; r + 1 < rings.length; r += 1) {
    for (let s = 0; s < segments; s += 1) {
      const n = (s + 1) % segments;
      const at = (ring: number, i: number): Vec3 => rings[ring]?.[i] as Vec3;
      // Angles run from +x towards +z, clockwise from above: the next point is on the left seen from outside.
      points.push(...quad(at(r, n), at(r, s), at(r + 1, s), at(r + 1, n)));
      const dark = r < rim ? 0.45 * next() : 0;
      const [low, high] = [r, r + 1].map((ring) =>
        mix(shade[ring] as ColorValue, COLORS.rockDark, dark),
      ) as [ColorValue, ColorValue];
      colors.push(low, low, high, low, high, high);
    }
  }
  return paintedFacets(points, colors);
}

/** What glows on it whatever happens: the melt in the crater and the streams on the front. */
function melt(): BufferGeometry {
  const rings = ringPoints();
  const { rings: profile, segments, rim, streams } = CONE;
  const points: Vec3[] = [];
  const colors: ColorValue[] = [];
  const inner = rings[profile.length - 1] ?? [];
  const middle: Vec3 = [0, 1.05, 0];
  inner.forEach((p, s) => {
    points.push(middle, inner[(s + 1) % segments] as Vec3, p);
    colors.push(COLORS.glow, COLORS.crater, COLORS.crater);
  });
  const next = createPrng(63);
  for (const segment of streams) {
    // Between the two edges of one segment, so that the strip lies on the facets; a little off them.
    const edge = (r: number, t: number): Vec3 => {
      const [a, b] = [rings[r]?.[segment] as Vec3, rings[r]?.[segment + 1] as Vec3];
      const at = (i: 0 | 1 | 2): number => a[i] + (b[i] - a[i]) * t;
      return [at(0), at(1) + 0.035, at(2) + 0.03];
    };
    const cuts = Array.from({ length: rim + 1 }, (_, r): readonly [number, number] => {
      const width = 0.3 + 0.35 * (1 - r / rim);
      const from = (1 - width) * next();
      return [from, from + width];
    });
    for (let r = 0; r < rim; r += 1) {
      const [low, high] = [cuts[r], cuts[r + 1]];
      if (low === undefined || high === undefined) continue;
      points.push(
        ...quad(edge(r, low[1]), edge(r, low[0]), edge(r + 1, high[0]), edge(r + 1, high[1])),
      );
      const c = (ring: number): ColorValue => mix(COLORS.streamFoot, COLORS.streamTop, ring / rim);
      colors.push(c(r), c(r), c(r + 1), c(r), c(r + 1), c(r + 1));
    }
  }
  return paintedFacets(points, colors);
}

/** The still parts of the cone: rock and melt. */
export function createCone(kit: RendererKit, layout: LevelLayout): Mesh[] {
  const rock = new Mesh(kit.geometries.get("env:volcano-rim|cone", mountain), kit.materials.matte);
  rock.name = "env-cone";
  const hot = new Mesh(kit.geometries.get("env:volcano-rim|melt", melt), kit.materials.unlit);
  hot.name = "env-melt";
  for (const mesh of [rock, hot]) mesh.position.set(layout.width / 2, 0, -CONE.behind);
  return [rock, hot];
}

/**
 * "cone-glow": a dome of melt in the crater. movers.ts scales it with the rumble, and the halo round it (`swellHalo`),
 * which is off at low quality, as every halo is; the dome shows the rumble there.
 */
export function createConeGlow(kit: RendererKit, layout: LevelLayout): Mesh {
  const glow = new Mesh(
    kit.geometries.get("env:volcano-rim|glow", () =>
      bakeParts([
        {
          shape: {
            kind: "sphere",
            radius: 0.34,
            widthSegments: 14,
            heightSegments: 5,
            thetaLength: Math.PI / 2,
          },
          color: COLORS.glow,
          gradient: { axis: "y", from: COLORS.crater, to: COLORS.glow },
          scale: [1.7, 0.75, 0.85],
        },
      ]),
    ),
    kit.materials.unlit,
  );
  glow.name = "cone-glow";
  glow.position.set(...craterOf(layout));
  markDynamic(glow);
  return glow;
}

/** The halo round the dome: the first of the kitchen's halos, which are drawn together ("env-halos"). */
export function coneHalo(layout: LevelLayout): GlowSource {
  const [x, y, z] = craterOf(layout);
  return { at: [x, y + 0.1, z], radius: 0.42, color: COLORS.halo };
}

/** What makes that halo `size` times as large, growing out of the crater as the dome does. Allocates nothing. */
export function swellHalo(halos: InstancedMesh, layout: LevelLayout): (size: number) => void {
  const [x, y, z] = craterOf(layout);
  const rest = new Matrix4();
  halos.getMatrixAt(0, rest);
  const matrix = new Matrix4();
  let shown = 1;
  return (size) => {
    if (size === shown) return;
    shown = size;
    matrix.makeScale(size, size, size).setPosition(x * (1 - size), y * (1 - size), z * (1 - size));
    halos.setMatrixAt(0, matrix.multiply(rest));
    halos.instanceMatrix.needsUpdate = true;
  };
}
