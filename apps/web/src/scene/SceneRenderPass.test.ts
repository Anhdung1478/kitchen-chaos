import { RENDER_SETTINGS } from "@kc/game-renderer";
import { RenderPass } from "postprocessing";
import {
  BufferGeometry,
  Camera,
  LinearSRGBColorSpace,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  NoToneMapping,
  REVISION,
  Scene,
  type ToneMapping,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { WebGLLights } from "three/src/renderers/webgl/WebGLLights.js";
import { WebGLPrograms } from "three/src/renderers/webgl/WebGLPrograms.js";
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

/**
 * The colours at High rest on a switch three has for headsets, not on a documented one: its own source
 * marks it "TODO Remove this when possible" (WebXRManager).
 */
describe("three's switch for tone mapping into a buffer", () => {
  /**
   * Before raising it, play 6-1 (also while the volcano rumbles) and the night market at Medium and at
   * High, side by side. The lava, the flames, the lanterns and the yellow serving hatch must have the
   * same colours at both, with more glow at High. Pale or pink ones are tone mapped twice or with the
   * whole picture; harsh, too bright walls and counters are not tone mapped at all. The test below
   * reads only one of the two places in three that look at the switch (the other is in WebGLRenderer).
   */
  it("was last checked by eye with this three", () => {
    expect(REVISION).toBe("187");
  });

  it("makes three's own program parameters tone map lit materials, not unlit ones, in linear light", () => {
    const { gl, target } = fakes();
    const extensions = { has: () => false, get: () => null, init: () => undefined };
    const renderer = {
      get toneMapping() {
        return gl.toneMapping;
      },
      getRenderTarget: () => target,
      state: { buffers: { depth: { getReversed: () => false } } },
      shadowMap: { enabled: false, type: 0 },
    };
    // The installed three's code; what it asks of a real context is all in these stand-ins.
    const programs = new WebGLPrograms(
      renderer as never,
      { get: () => null } as never,
      extensions as never,
      { precision: "highp", logarithmicDepthBuffer: false } as never,
      {} as never,
      { numPlanes: 0, numIntersection: 0 } as never,
    );
    const lights = new WebGLLights(extensions as never).state;
    const parameters = (material: Material) => {
      const mesh = new Mesh(new BufferGeometry(), material);
      const p = programs.getParameters(material, lights, [], new Scene(), mesh, []);
      return { toneMapping: p.toneMapping, outputColorSpace: p.outputColorSpace };
    };
    const lit = new MeshStandardMaterial();
    const unlit = new MeshBasicMaterial({ toneMapped: false });

    gl.toneMapping = NeutralToneMapping;
    // Without the switch three leaves the tone mapping out of any buffer.
    expect(parameters(lit).toneMapping).toBe(NoToneMapping);
    gl.toneMapping = NoToneMapping;

    withSceneToneMapping(gl, target, () => {
      expect(parameters(lit)).toEqual({
        toneMapping: NeutralToneMapping,
        outputColorSpace: LinearSRGBColorSpace,
      });
      expect(parameters(unlit)).toEqual({
        toneMapping: NoToneMapping,
        outputColorSpace: LinearSRGBColorSpace,
      });
    });
  });
});
