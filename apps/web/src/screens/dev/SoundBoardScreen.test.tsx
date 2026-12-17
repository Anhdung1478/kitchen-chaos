import { render, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

const { cleanup, mountSoundBoard, engine } = vi.hoisted(() => {
  const cleanup = vi.fn();
  return { cleanup, mountSoundBoard: vi.fn(() => cleanup), engine: { marker: "engine" } };
});
vi.mock("../../audio/sound-board", () => ({ mountSoundBoard }));
vi.mock("../../game/audioBridge", () => ({ audioEngine: engine }));

import { SoundBoardScreen } from "./SoundBoardScreen";

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

describe("SoundBoardScreen", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("mounts the board on its div with the shared engine and cleans up on unmount", () => {
    const { container, unmount } = render(<SoundBoardScreen />);
    expect(mountSoundBoard).toHaveBeenCalledTimes(1);
    expect(mountSoundBoard).toHaveBeenCalledWith(container.firstElementChild, engine);
    expect(cleanup).not.toHaveBeenCalled();
    unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("is routed at /dev/sound without a login in mode development", async () => {
    vi.stubEnv("MODE", "development");
    vi.resetModules();
    const { AppRoutes: Routes } = await import("../../app/routes");
    mountSoundBoard.mockClear();
    render(
      <MemoryRouter initialEntries={["/dev/sound"]}>
        <Routes />
      </MemoryRouter>,
    );
    await waitFor(() => expect(mountSoundBoard).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["mode test", { MODE: "test" }],
    ["mode production", { MODE: "production" }],
    ["DEV false", { MODE: "development", DEV: false }],
  ] as const)(
    "has no /dev/sound route with %s: it redirects like any unknown path",
    async (_n, env) => {
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
      vi.resetModules();
      const { AppRoutes: Routes } = await import("../../app/routes");
      mountSoundBoard.mockClear();
      const { findByTestId } = render(
        <MemoryRouter initialEntries={["/dev/sound"]}>
          <Routes />
          <Where />
        </MemoryRouter>,
      );
      await waitFor(async () =>
        expect((await findByTestId("where")).textContent).not.toBe("/dev/sound"),
      );
      expect(mountSoundBoard).not.toHaveBeenCalled();
    },
  );
});
