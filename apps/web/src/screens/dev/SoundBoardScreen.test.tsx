import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

const { cleanup, mountSoundBoard, engine } = vi.hoisted(() => {
  const cleanup = vi.fn();
  return { cleanup, mountSoundBoard: vi.fn(() => cleanup), engine: { marker: "engine" } };
});
vi.mock("../../audio", () => ({ mountSoundBoard }));
vi.mock("../../game/audioBridge", () => ({ audioEngine: engine }));

import { SoundBoardScreen } from "./SoundBoardScreen";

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

  it.each(["test", "production"])("has no /dev/sound route in mode %s", async (mode) => {
    vi.stubEnv("MODE", mode);
    vi.resetModules();
    const { AppRoutes: Routes } = await import("../../app/routes");
    mountSoundBoard.mockClear();
    render(
      <MemoryRouter initialEntries={["/dev/sound"]}>
        <Routes />
      </MemoryRouter>,
    );
    expect(mountSoundBoard).not.toHaveBeenCalled();
  });
});
