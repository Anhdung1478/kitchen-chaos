import { RENDER_SETTINGS } from "@kc/game-renderer";
import { RenderPass } from "postprocessing";
import {
  Camera,
  LinearSRGBColorSpace,
  NeutralToneMapping,
  NoToneMapping,
  Scene,
  type ToneMapping,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SceneRenderPass } from "./SceneRenderPass";
import { withSceneToneMapping } from "./sceneToneMapping";

const fakes = () => ({
  gl: { toneMapping: NoToneMapping as ToneMapping },
  target: new WebGLRenderTarget(1, 1) as WebGLRenderTarget & { isXRRenderTarget?: boolean },
});
const state = ({ gl, target }: ReturnType<typeof fakes>) => ({
  toneMapping: gl.toneMapping,
  // What three r187 reads to leave the tone mapping to the materials, and which light they write.
  headset: target.isXRRenderTarget === true,
  colorSpace: target.texture.colorSpace,
});
const MAPPED = { toneMapping: NeutralToneMapping, headset: true, colorSpace: LinearSRGBColorSpace };

afterEach(() => vi.restoreAllMocks());

describe("withSceneToneMapping", () => {
  it("draws with the renderer's tone mapping into linear light, and puts everything back", () => {
    expect(RENDER_SETTINGS.toneMapping).toBe(NeutralToneMapping);
    const f = fakes();
    const before = state(f);
    let during: unknown;
    withSceneToneMapping(f.gl, f.target, () => {
      during = state(f);
    });
    expect(during).toEqual(MAPPED);
    expect(state(f)).toEqual(before);
  });

  it("puts everything back when the draw throws", () => {
    const f = fakes();
    const before = state(f);
    expect(() =>
      withSceneToneMapping(f.gl, f.target, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(state(f)).toEqual(before);
  });
});

describe("SceneRenderPass", () => {
  it("renders the scene that way into the composer's buffer", () => {
    const f = fakes();
    const renderer = f.gl as WebGLRenderer;
    const drawn: unknown[] = [];
    const base = vi.spyOn(RenderPass.prototype, "render").mockImplementation(() => {
      drawn.push(state(f));
    });
    new SceneRenderPass(new Scene(), new Camera()).render(renderer, f.target, f.target, 0.016);
    expect(base.mock.calls).toEqual([[renderer, f.target, f.target, 0.016]]);
    expect(drawn).toEqual([MAPPED]);
    expect(f.gl.toneMapping).toBe(NoToneMapping);
  });
});
