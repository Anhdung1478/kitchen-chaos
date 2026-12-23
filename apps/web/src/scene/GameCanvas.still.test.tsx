// A match that ends leaves its last picture behind for the fade into the results.
import { render } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GameCanvas } from "./GameCanvas";
import { makeTestRuntime, type TestRuntime } from "./testing/testRuntime";

const gl = vi.hoisted(() => ({ render: vi.fn(), presents: true }));

vi.mock("@react-three/fiber", () => ({
  Canvas: ({
    children,
    onCreated,
  }: {
    children?: ReactNode;
    onCreated: (state: unknown) => void;
  }) => {
    const made = (el: HTMLCanvasElement | null) => {
      if (el) onCreated({ gl: { debug: {}, domElement: el, render: gl.render } });
    };
    return (
      <div>
        <canvas data-testid="gl" ref={made} />
        {children}
      </div>
    );
  },
}));
vi.mock("./ShaderWarmup", () => ({
  ShaderWarmup: ({ onPresented }: { onPresented: (shown: boolean) => void }) => {
    useEffect(() => onPresented(gl.presents), [onPresented]);
    return null;
  },
}));
vi.mock("./RuntimeDriver", () => ({ RuntimeDriver: () => null }));
vi.mock("./QualityApplier", () => ({ QualityApplier: () => null }));
vi.mock("./Lighting", () => ({ Lighting: () => null }));
vi.mock("./KitchenScene", () => ({ KitchenScene: () => null }));
vi.mock("./TargetLayer", () => ({ TargetLayer: () => null }));
vi.mock("./PostFx", () => ({ PostFx: () => null, postFxActive: () => false }));

let rt: TestRuntime;
beforeEach(() => {
  rt = makeTestRuntime();
  gl.render.mockClear();
  Element.prototype.animate = vi.fn() as never;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: () => undefined,
  } as never);
});
afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate;
  vi.restoreAllMocks();
  rt.dispose();
});

it.each([
  [true, 1],
  [false, 0],
])("with the kitchen shown: %s, it draws it %i more time as it leaves", (presents, times) => {
  gl.presents = presents;
  const { unmount, getByTestId } = render(<GameCanvas runtime={rt.runtime} />);
  const canvas = getByTestId("gl");
  const place = canvas.parentElement as HTMLElement;
  unmount();
  expect(gl.render).toHaveBeenCalledTimes(times);
  expect(place.contains(canvas)).toBe(!presents);
});
