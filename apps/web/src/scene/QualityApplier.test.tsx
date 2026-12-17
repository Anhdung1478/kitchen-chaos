import { createRendererKit, type RendererKit } from "@kc/game-renderer";
import { act, render } from "@testing-library/react";
import { Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSettings } from "../state/settings";
import { KitContext } from "./kit";
import { QualityApplier } from "./QualityApplier";

const fiber = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (s: unknown) => unknown) => select(fiber.state),
}));

const original = useSettings.getState().value;
const setQuality = (quality: "low" | "medium" | "high") =>
  act(() =>
    useSettings.setState({ value: { ...original, graphics: { ...original.graphics, quality } } }),
  );

let kit: RendererKit;
let setKitQuality: ReturnType<typeof vi.spyOn>;
const gl = { shadowMap: { enabled: true }, setPixelRatio: vi.fn<(r: number) => void>() };

describe("QualityApplier", () => {
  beforeEach(() => {
    kit = createRendererKit();
    setKitQuality = vi.spyOn(kit, "setQuality");
    gl.setPixelRatio.mockClear();
    fiber.state = { gl, scene: new Scene() };
    useSettings.setState({
      value: { ...original, graphics: { ...original.graphics, quality: "medium" } },
    });
  });
  afterEach(() => {
    useSettings.setState({ value: original });
    kit.dispose();
  });

  it("applies the quality on mount and once more per change, through the kit only here", () => {
    render(
      <KitContext.Provider value={kit}>
        <QualityApplier />
      </KitContext.Provider>,
    );
    expect(setKitQuality).toHaveBeenCalledTimes(1);
    expect(setKitQuality).toHaveBeenLastCalledWith("medium");
    setQuality("high");
    expect(setKitQuality).toHaveBeenCalledTimes(2);
    expect(setKitQuality).toHaveBeenLastCalledWith("high");
    expect(kit.quality).toBe("high");
    setQuality("low");
    expect(setKitQuality).toHaveBeenCalledTimes(3);
    expect(gl.shadowMap.enabled).toBe(false);
    expect(gl.setPixelRatio).toHaveBeenCalledTimes(3);
  });
});
