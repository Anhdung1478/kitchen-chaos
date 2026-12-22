import { QUALITY_PRESETS, RENDER_SETTINGS } from "@kc/game-renderer";
import { render } from "@testing-library/react";
import { ToneMappingMode } from "postprocessing";
import { createRef, type ReactNode, type Ref } from "react";
import { NeutralToneMapping } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSettings } from "../state/settings";
import { PostFx } from "./PostFx";

const spies = vi.hoisted(() => ({
  tone: vi.fn<(p: Record<string, unknown>) => null>(() => null),
  n8ao: vi.fn<(p: Record<string, unknown>) => null>(() => null),
  bloom: vi.fn<(p: Record<string, unknown>) => null>(() => null),
}));
vi.mock("@react-three/postprocessing", () => ({
  EffectComposer: ({
    children,
    multisampling,
    enabled,
    ref,
  }: {
    children?: ReactNode;
    multisampling?: number;
    enabled?: boolean;
    ref?: Ref<HTMLDivElement>;
  }) => (
    <div
      data-testid="composer"
      data-multisampling={multisampling}
      data-enabled={String(enabled)}
      ref={ref}
    >
      {children}
    </div>
  ),
  ToneMapping: (p: Record<string, unknown>) => spies.tone(p),
  N8AO: (p: Record<string, unknown>) => spies.n8ao(p),
  Bloom: (p: Record<string, unknown>) => spies.bloom(p),
}));

const original = useSettings.getState().value;
const setQuality = (quality: "low" | "medium" | "high") =>
  useSettings.setState({ value: { ...original, graphics: { ...original.graphics, quality } } });

describe("PostFx", () => {
  afterEach(() => {
    useSettings.setState({ value: original });
    spies.n8ao.mockClear();
    spies.tone.mockClear();
    spies.bloom.mockClear();
  });

  it("applies the renderer's neutral tone mapping after N8AO at high, since the composer disables it", () => {
    expect(RENDER_SETTINGS.toneMapping).toBe(NeutralToneMapping);
    setQuality("high");
    render(<PostFx />);
    expect(spies.tone).toHaveBeenCalledTimes(1);
    expect(spies.tone.mock.calls[0]?.[0]).toMatchObject({ mode: ToneMappingMode.NEUTRAL });
  });

  it.each(["low", "medium"] as const)("renders nothing at %s", (q) => {
    setQuality(q);
    const { container } = render(<PostFx />);
    expect(container).toBeEmptyDOMElement();
    expect(spies.n8ao).not.toHaveBeenCalled();
    expect(spies.bloom).not.toHaveBeenCalled();
  });

  it("draws only while enabled (ShaderWarmup holds it back until the scene is ready), and hands out the composer", () => {
    setQuality("high");
    const ref = createRef<never>();
    const { getByTestId, rerender } = render(<PostFx enabled={false} composerRef={ref} />);
    expect(getByTestId("composer")).toHaveAttribute("data-enabled", "false");
    expect(ref.current).toBe(getByTestId("composer"));
    rerender(<PostFx enabled composerRef={ref} />);
    expect(getByTestId("composer")).toHaveAttribute("data-enabled", "true");
    rerender(<PostFx />);
    expect(getByTestId("composer")).toHaveAttribute("data-enabled", "true");
  });

  it("renders one N8AO with the preset's values at high", () => {
    setQuality("high");
    const { getByTestId } = render(<PostFx />);
    expect(getByTestId("composer")).toHaveAttribute("data-multisampling", "4");
    const ao = QUALITY_PRESETS.high.ao;
    expect(spies.n8ao).toHaveBeenCalledTimes(1);
    expect(spies.n8ao.mock.calls[0]?.[0]).toMatchObject({
      aoRadius: ao?.aoRadius,
      distanceFalloff: ao?.distanceFalloff,
      intensity: ao?.intensity,
      quality: ao?.quality,
      halfRes: ao?.halfRes,
    });
  });

  it("blooms with the preset's values between N8AO and the tone mapping at high", () => {
    setQuality("high");
    render(<PostFx />);
    const bloom = QUALITY_PRESETS.high.bloom;
    expect(spies.bloom).toHaveBeenCalledTimes(1);
    expect(spies.bloom.mock.calls[0]?.[0]).toEqual({
      mipmapBlur: true,
      luminanceThreshold: bloom?.threshold,
      intensity: bloom?.intensity,
      radius: bloom?.radius,
    });
    const at = (spy: { mock: { invocationCallOrder: number[] } }) =>
      spy.mock.invocationCallOrder[0] ?? NaN;
    expect(at(spies.n8ao)).toBeLessThan(at(spies.bloom));
    expect(at(spies.bloom)).toBeLessThan(at(spies.tone));
  });
});
