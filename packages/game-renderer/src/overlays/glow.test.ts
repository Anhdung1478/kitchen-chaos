import { AdditiveBlending, Matrix4, Vector3, type ShaderMaterial } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../kit";
import { CAMERA_ELEVATION_DEG } from "../scene/camera";
import { GLOW, createGlowSprites } from "./glow";

const kits: RendererKit[] = [];
const kit = (options?: Parameters<typeof createRendererKit>[0]): RendererKit => {
  const k = createRendererKit(options);
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const LANTERN = { at: [1, 2, 3], radius: 0.2, color: 0xffb068 } as const;

describe("createGlowSprites", () => {
  it("faces the game's camera, three times as wide as the lamp, and only adds light", () => {
    const mesh = createGlowSprites(kit(), [LANTERN]);
    const m = new Matrix4();
    mesh.getMatrixAt(0, m);
    const normal = new Vector3(0, 0, 1).transformDirection(m);
    const angle = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
    expect(normal.y).toBeCloseTo(Math.sin(angle));
    expect(normal.z).toBeCloseTo(Math.cos(angle));
    expect(new Vector3().setFromMatrixScale(m).x).toBeCloseTo(0.2 * GLOW.reach);
    expect((mesh.material as ShaderMaterial).blending).toBe(AdditiveBlending);
    expect((mesh.material as ShaderMaterial).depthWrite).toBe(false);
  });

  it("adds more light where the composer tone maps later: linear light shows less on a lit lamp", () => {
    const { fragmentShader } = createGlowSprites(kit(), [LANTERN]).material as ShaderMaterial;
    const composed = /#ifndef TONE_MAPPING([\s\S]*?)#endif/.exec(fragmentShader)?.[1];
    expect(composed).toContain(`light * ${GLOW.composed}`);
    expect(composed).toContain(`${GLOW.core} * pow(near`);
  });

  it("follows the quality until it is disposed", () => {
    const k = kit({ quality: "high" });
    const mesh = createGlowSprites(k, [LANTERN]);
    expect(mesh.visible).toBe(true);
    k.setQuality("low");
    expect(mesh.visible).toBe(false);
    k.setQuality("medium");
    expect(mesh.visible).toBe(true);
    mesh.dispose();
    k.setQuality("low");
    expect(mesh.visible).toBe(true);
  });
});
