import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

const { cleanup, mountSoundBoard, engine } = vi.hoisted(() => {
  const cleanup = vi.fn();
  return { cleanup, mountSoundBoard: vi.fn(() => cleanup), engine: { marker: "engine" } };
});
vi.mock("../../audio", () => ({ mountSoundBoard }));
vi.mock("../../game/audioBridge", () => ({ audioEngine: engine }));

import { AppRoutes } from "../../app/routes";
import { SoundBoardScreen } from "./SoundBoardScreen";

describe("SoundBoardScreen", () => {
  it("mounts the board on its div with the shared engine and cleans up on unmount", () => {
    const { container, unmount } = render(<SoundBoardScreen />);
    expect(mountSoundBoard).toHaveBeenCalledTimes(1);
    expect(mountSoundBoard).toHaveBeenCalledWith(container.firstElementChild, engine);
    expect(cleanup).not.toHaveBeenCalled();
    unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("is routed at /dev/sound without a login while import.meta.env.DEV is true", async () => {
    mountSoundBoard.mockClear();
    render(
      <MemoryRouter initialEntries={["/dev/sound"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    await waitFor(() => expect(mountSoundBoard).toHaveBeenCalledTimes(1));
  });
});
