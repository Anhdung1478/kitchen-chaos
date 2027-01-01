import { Color, SRGBColorSpace, type BufferGeometry } from "three";
import { buildShape, deform, normalizeGeometry, recolor, transformed } from "../../../geometry";
import { tones } from "../../../paint";
import { PAINT_TOY_EGG } from "../../../style/paint-proteins";

/**
 * The raw egg, which keeps a shading of its own: one plump shell with a two-tone candy gradient and a painted shine,
 * on the glossy material. The painter's light of the other painted looks is not run over it.
 */

type V3 = readonly [number, number, number];
type Rgb = [number, number, number];

const SHELL = tones(PAINT_TOY_EGG).shell;
const rad = (deg: number): number => (deg * Math.PI) / 180;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (from: number, to: number, v: number): number => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** A volume grown out of the unit ball: `shape` gets the point on the unit ball (the poles on y). */
function form(
  segments: readonly [number, number],
  color: Rgb,
  shape: (p: V3) => V3,
): BufferGeometry {
  const base = buildShape({
    kind: "sphere",
    radius: 1,
    widthSegments: segments[0],
    heightSegments: segments[1],
  });
  const painted = recolor(base, () => color);
  const out = deform(painted, (p) => [...shape(p)] as [number, number, number]);
  base.dispose();
  painted.dispose();
  return out;
}

const YELLOW = 1 / 6;
/** Where the painted shine looks from: up, left and a little to the front (a unit vector). */
const SHINE_FROM = [-0.45, 0.78, 0.43] as const;

/**
 * The two-tone candy gradient, painted into the vertex colours: lighter and a little nearer to
 * yellow where a surface looks up, deeper, more saturated and warmer on its sides and underneath, and a soft painted
 * shine up and to the left.
 */
function toyShade(
  g: BufferGeometry,
  options: { light?: number; deep?: number; shine?: number } = {},
): BufferGeometry {
  const { light = 0.5, deep = 0.5, shine = 0.4 } = options;
  const out = normalizeGeometry(g);
  out.computeBoundingBox();
  const minY = out.boundingBox?.min.y ?? 0;
  const span = Math.max(1e-6, (out.boundingBox?.max.y ?? 1) - minY);
  const pos = out.getAttribute("position");
  const normal = out.getAttribute("normal");
  const colors = out.getAttribute("color");
  const c = new Color();
  const hsl = { h: 0, s: 0, l: 0 };
  for (let i = 0; i < pos.count; i += 1) {
    const height = (pos.getY(i) - minY) / span;
    const k = 0.7 * normal.getY(i) + 0.3 * (2 * height - 1);
    const up = smooth(0.35, 1, k) * light;
    const down = smooth(0.45, -0.75, k) * deep;
    c.setRGB(colors.getX(i), colors.getY(i), colors.getZ(i));
    c.getHSL(hsl, SRGBColorSpace);
    // The signed way from yellow to this hue, in turns (-0.5 to 0.5).
    const off = ((((hsl.h - YELLOW + 0.5) % 1) + 1) % 1) - 0.5;
    const h = hsl.h + (Math.abs(off) > 0.02 ? Math.sign(off) * (0.035 * down - 0.008 * up) : 0);
    const s = clamp01(hsl.s * (1 + 0.25 * down - 0.1 * up) + 0.06 * down);
    const l = clamp01(hsl.l * (1 - 0.34 * down) + (1 - hsl.l) * 0.32 * up * Math.min(1, hsl.l * 2));
    c.setHSL((h + 1) % 1, s, l, SRGBColorSpace);
    const facing =
      normal.getX(i) * SHINE_FROM[0] +
      normal.getY(i) * SHINE_FROM[1] +
      normal.getZ(i) * SHINE_FROM[2];
    const gleam = smooth(0.8, 1, facing) ** 2 * shine * Math.min(1, 0.25 + hsl.l * 1.5);
    colors.setXYZ(
      i,
      c.r + (1 - c.r) * gleam,
      c.g * (1 - 0.1 * down) + (1 - c.g) * gleam,
      c.b * (1 - 0.2 * down) + (1 - c.b) * gleam,
    );
  }
  colors.needsUpdate = true;
  g.dispose();
  return out;
}

/** The raw egg, finished: centred on x and z, standing on y 0. Blunt at -x, narrower at +x, lying askew. */
export function toyEggRaw(): BufferGeometry {
  const egg = form([24, 14], [...SHELL], ([x, y, z]) => {
    const w = 0.152 * (1 - 0.18 * x - 0.05 * x * x);
    return [x * 0.2, y * w, z * w];
  });
  const turned = transformed(egg, { rotation: [0, rad(28), rad(14)] });
  egg.dispose();
  turned.computeBoundingBox();
  const box = turned.boundingBox;
  if (box) turned.translate(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);
  const out = toyShade(turned, { shine: 0.75 });
  out.computeBoundingBox();
  out.translate(0, -(out.boundingBox?.min.y ?? 0), 0);
  return out;
}
