import { render, screen } from "@testing-library/react";
import { lazy, Suspense } from "react";
import { describe, expect, it, vi } from "vitest";
import { SceneErrorBoundary } from "./SceneErrorBoundary";

vi.mock("../../net/roomClient", () => ({ roomClient: { leave: vi.fn() } }));

describe("SceneErrorBoundary", () => {
  it("shows the Reload / Leave room panel when the scene chunk fails to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const Broken = lazy(() => Promise.reject(new Error("chunk failed")));
    render(
      <SceneErrorBoundary>
        <Suspense fallback={null}>
          <Broken />
        </Suspense>
      </SceneErrorBoundary>,
    );
    expect(await screen.findByTestId("game-no-runtime")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leave room" })).toBeInTheDocument();
  });

  it("renders its children while nothing fails", () => {
    render(
      <SceneErrorBoundary>
        <p>scene</p>
      </SceneErrorBoundary>,
    );
    expect(screen.getByText("scene")).toBeInTheDocument();
  });
});
