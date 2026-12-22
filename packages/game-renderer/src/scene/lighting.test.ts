import { Box3, Color, Fog, Vector3, WebGLRenderTarget, type DirectionalLight } from "three";
import { describe, expect, it, vi } from "vitest";
import { LEVEL_THEMES, type LevelTheme } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { THEMES } from "../style/palette";
import { LIGHTING_PRESETS, createLightingRig } from "./lighting";
import { QUALITY_PRESETS } from "./quality";

function level(w: number, d: number, h = 1.3): Box3 {
  return new Box3(new Vector3(0, 0, 0), new Vector3(w, h, d));
}
const SIZES: readonly (readonly [number, number])[] = [
  [14, 10],
  [16, 11],
  [17, 10],
  [12, 9],
];

/** Independent light-space basis: z = towards the light, x = up cross z, y = z cross x. */
function lightBasis(direction: readonly [number, number, number]) {
  const len = Math.hypot(...direction);
  const z = direction.map((v) => v / len) as [number, number, number];
  const cross = (a: number[], b: number[]): [number, number, number] => [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  const xRaw = cross([0, 1, 0], z);
  const xl = Math.hypot(...xRaw);
  const x = xRaw.map((v) => v / xl) as [number, number, number];
  return { x, y: cross(z, x), z };
}

function keyOf(kit: RendererKit, id: LevelTheme = "starter-kitchen") {
  const rig = createLightingRig(kit, id);
  return { rig, key: rig.key };
}

describe("LIGHTING_PRESETS", () => {
  it("has the brief's numbers", () => {
    expect(LIGHTING_PRESETS["starter-kitchen"]).toEqual({
      keyColor: 0xffe6bf,
      keyIntensity: 2.4,
      keyDirection: [-0.6, 1, 0.5],
      skyColor: 0xfff3df,
      groundColor: 0xc9a27a,
      fillIntensity: 1.0,
      fog: null,
    });
    expect(LIGHTING_PRESETS["night-market"]).toEqual({
      keyColor: 0xffeed8,
      keyIntensity: 2.3,
      keyDirection: [0.2, 1, 0.35],
      skyColor: 0xa098b8,
      groundColor: 0x3a2c34,
      fillIntensity: 1.2,
      fog: { color: 0x0d1126, near: 46, far: 90 },
    });
    expect(LIGHTING_PRESETS["floating-restaurant"]).toEqual({
      keyColor: 0xffc27a,
      keyIntensity: 2.2,
      keyDirection: [0.8, 0.55, 0.35],
      skyColor: 0xffd9b0,
      groundColor: 0x3f8fa3,
      fillIntensity: 0.85,
      fog: { color: 0xf0b48a, near: 45, far: 110 },
    });
    expect(LIGHTING_PRESETS["test-kitchen"]).toEqual({
      keyColor: 0xffffff,
      keyIntensity: 2.4,
      keyDirection: [-0.3, 1, 0.5],
      skyColor: 0xffffff,
      groundColor: 0xbfbfbf,
      fillIntensity: 1.2,
      fog: null,
    });
  });
});

describe("createLightingRig", () => {
  it("builds each level's lights, background and fog", () => {
    const kit = createRendererKit();
    for (const id of LEVEL_THEMES) {
      const preset = LIGHTING_PRESETS[id];
      const { rig, key } = keyOf(kit, id);
      expect(key.color.getHex()).toBe(preset.keyColor);
      expect(key.intensity).toBe(preset.keyIntensity);
      expect(rig.fill.color.getHex()).toBe(preset.skyColor);
      expect(rig.fill.groundColor.getHex()).toBe(preset.groundColor);
      expect(rig.fill.intensity).toBe(preset.fillIntensity);
      expect(rig.background.equals(new Color(THEMES[id].background))).toBe(true);
      if (preset.fog === null) expect(rig.fog).toBeNull();
      else {
        expect(rig.fog).toBeInstanceOf(Fog);
        expect(rig.fog?.color.getHex()).toBe(preset.fog.color);
        expect([rig.fog?.near, rig.fog?.far]).toEqual([preset.fog.near, preset.fog.far]);
      }
      const offset = key.position.clone().sub(key.target.position);
      expect(offset.length()).toBeCloseTo(30, 9);
      const expected = new Vector3(...preset.keyDirection).normalize();
      expect(offset.normalize().distanceTo(expected)).toBeLessThan(1e-12);
      expect(key.parent).toBe(rig.root);
      expect(key.target.parent).toBe(rig.root);
      expect(key.shadow.bias).toBe(-0.0005);
      expect(key.shadow.normalBias).toBe(0.02);
    }
    kit.dispose();
  });

  it("follows the kit quality and re-creates the shadow map when its size changes", () => {
    const kit = createRendererKit({ quality: "low" });
    const { key } = keyOf(kit);
    expect(key.castShadow).toBe(false);
    kit.setQuality("high");
    expect(key.castShadow).toBe(true);
    expect(key.shadow.mapSize.x).toBe(2048);
    expect(key.shadow.mapSize.y).toBe(2048);
    expect(key.shadow.radius).toBe(4);

    const map = new WebGLRenderTarget(8, 8);
    const disposeMap = vi.spyOn(map, "dispose");
    key.shadow.map = map;
    kit.setQuality("medium");
    expect(disposeMap).toHaveBeenCalledTimes(1);
    expect(key.shadow.map).toBeNull();
    expect(key.shadow.mapSize.x).toBe(1024);
    expect(key.shadow.radius).toBe(3);

    const kept = new WebGLRenderTarget(8, 8);
    const disposeKept = vi.spyOn(kept, "dispose");
    key.shadow.map = kept;
    kit.setQuality("high");
    kit.setQuality("medium");
    // Each size change drops the previous map; medium -> high -> medium dropped it at least once.
    expect(disposeKept).toHaveBeenCalled();

    const last = new WebGLRenderTarget(8, 8);
    const disposeLast = vi.spyOn(last, "dispose");
    key.shadow.map = last;
    kit.setQuality("low");
    expect(key.castShadow).toBe(false);
    expect(disposeLast).toHaveBeenCalledTimes(1);
    expect(key.shadow.map).toBeNull();
    kit.dispose();
  });

  it("matches the preset numbers for every quality", () => {
    const kit = createRendererKit();
    const { key } = keyOf(kit);
    for (const quality of ["low", "medium", "high"] as const) {
      kit.setQuality(quality);
      const settings = QUALITY_PRESETS[quality];
      expect(key.castShadow).toBe(settings.shadows);
      if (settings.shadows) {
        expect(key.shadow.mapSize.x).toBe(settings.shadowMapSize);
        expect(key.shadow.radius).toBe(settings.shadowRadius);
      }
    }
    kit.dispose();
  });

  it("keeps shadows off when asked to, at any quality", () => {
    const kit = createRendererKit({ quality: "high" });
    const rig = createLightingRig(kit, "starter-kitchen", { shadows: false });
    expect(rig.key.castShadow).toBe(false);
    kit.setQuality("medium");
    expect(rig.key.castShadow).toBe(false);
    kit.dispose();
  });

  for (const id of LEVEL_THEMES) {
    for (const [w, d] of SIZES) {
      it(`fits the shadow camera around every corner: ${id} ${w}x${d}`, () => {
        const kit = createRendererKit({ quality: "medium" });
        const { rig, key } = keyOf(kit, id);
        // Off-centre bounds: the target must follow.
        const box = level(w, d).translate(new Vector3(5, 0, -3));
        rig.fitShadow(box);
        key.shadow.updateMatrices(key);
        const camera = key.shadow.camera;
        expect(key.target.position.toArray()).toEqual(box.getCenter(new Vector3()).toArray());

        const basis = lightBasis(LIGHTING_PRESETS[id].keyDirection);
        const centre = box.getCenter(new Vector3());
        const lo = [Infinity, Infinity, Infinity];
        const hi = [-Infinity, -Infinity, -Infinity];
        for (const x of [box.min.x, box.max.x])
          for (const y of [box.min.y, box.max.y])
            for (const z of [box.min.z, box.max.z]) {
              const rel = [x - centre.x, y - centre.y, z - centre.z];
              const proj = [basis.x, basis.y, basis.z].map(
                (axis) => axis[0] * rel[0]! + axis[1] * rel[1]! + axis[2] * rel[2]!,
              );
              proj.forEach((v, i) => {
                lo[i] = Math.min(lo[i]!, v);
                hi[i] = Math.max(hi[i]!, v);
              });
              const p = new Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse);
              expect(p.x).toBeGreaterThanOrEqual(camera.left);
              expect(p.x).toBeLessThanOrEqual(camera.right);
              expect(p.y).toBeGreaterThanOrEqual(camera.bottom);
              expect(p.y).toBeLessThanOrEqual(camera.top);
              expect(-p.z).toBeGreaterThanOrEqual(camera.near);
              expect(-p.z).toBeLessThanOrEqual(camera.far);
              const ndc = new Vector3(x, y, z)
                .applyMatrix4(camera.matrixWorldInverse)
                .applyMatrix4(camera.projectionMatrix);
              for (const v of [ndc.x, ndc.y, ndc.z]) {
                expect(Math.abs(v)).toBeLessThanOrEqual(1);
              }
            }
        // Grown by exactly 1.5 in light space (independent basis, hand-derived extents).
        expect(camera.left).toBeCloseTo(lo[0]! - 1.5, 6);
        expect(camera.right).toBeCloseTo(hi[0]! + 1.5, 6);
        expect(camera.bottom).toBeCloseTo(lo[1]! - 1.5, 6);
        expect(camera.top).toBeCloseTo(hi[1]! + 1.5, 6);
        expect(camera.far).toBeCloseTo(30 - lo[2]! + 1.5, 6);
        expect(camera.near).toBeCloseTo(Math.max(0.1, 30 - hi[2]! - 1.5), 6);
        // Texel density at medium and high: tight frustum keeps >= 40 / >= 80 texels per world unit.
        const span = Math.max(camera.right - camera.left, camera.top - camera.bottom);
        expect(1024 / span).toBeGreaterThan(40);
        expect(2048 / span).toBeGreaterThan(80);
        kit.dispose();
      });
    }
  }

  it("ignores empty bounds: the whole shadow frustum is unchanged", () => {
    const kit = createRendererKit();
    const { rig, key } = keyOf(kit);
    rig.fitShadow(level(14, 10));
    const snapshot = () => {
      const c = key.shadow.camera;
      return [
        key.position.toArray(),
        key.target.position.toArray(),
        [c.left, c.right, c.top, c.bottom, c.near, c.far],
        c.projectionMatrix.toArray(),
      ];
    };
    const before = snapshot();
    rig.fitShadow(new Box3());
    expect(snapshot()).toEqual(before);
    kit.dispose();
  });

  it("gives the same frustum when fitted twice", () => {
    const kit = createRendererKit();
    const { rig, key } = keyOf(kit);
    const box = level(16, 11).translate(new Vector3(2, 0, 1));
    rig.fitShadow(box);
    const c = key.shadow.camera;
    const first = [c.left, c.right, c.top, c.bottom, c.near, c.far, ...key.position.toArray()];
    rig.fitShadow(box);
    expect([c.left, c.right, c.top, c.bottom, c.near, c.far, ...key.position.toArray()]).toEqual(
      first,
    );
    kit.dispose();
  });

  describe("disposal", () => {
    it("leaves no quality listener behind after dispose", () => {
      const kit = createRendererKit({ quality: "low" });
      const { rig, key } = keyOf(kit);
      rig.dispose();
      rig.dispose();
      kit.setQuality("high");
      expect(key.castShadow).toBe(false);
      kit.dispose();
    });

    it("releases the shadow map and the listener when the kit is disposed", () => {
      const kit = createRendererKit({ quality: "high" });
      const { key } = keyOf(kit);
      const map = new WebGLRenderTarget(8, 8);
      const disposeMap = vi.spyOn(map, "dispose");
      key.shadow.map = map;
      const lightDispose = vi.spyOn(key as DirectionalLight, "dispose");
      kit.dispose();
      expect(disposeMap).toHaveBeenCalledTimes(1);
      expect(key.shadow.map).toBeNull();
      expect(lightDispose).toHaveBeenCalledTimes(1);
      kit.setQuality("low");
      expect(key.castShadow).toBe(true);
    });

    it("throws when created after the kit was disposed, leaving no listener", () => {
      const kit = createRendererKit();
      kit.dispose();
      const listener = vi.spyOn(kit, "onQualityChange");
      expect(() => createLightingRig(kit, "starter-kitchen")).toThrow();
      expect(listener).not.toHaveBeenCalled();
    });
  });
});
