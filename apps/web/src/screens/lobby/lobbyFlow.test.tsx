import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../app/routes";
import { RoomPhaseRouter } from "../../app/RoomPhaseRouter";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import type { RoomPlayer, RoomState } from "../../net/protocol";
import { useRoom } from "../../state/room";
import { useSession } from "../../state/session";
import { useToasts } from "../../state/toasts";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  setReady: vi.fn(),
  start: vi.fn(),
}));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));

const t = createT("en");
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function p(slot: 0 | 1, userId: string, ready: boolean): RoomPlayer {
  return { userId, slot, displayName: `Chef${slot}`, chefId: "tomato", ready, connected: true };
}
function room(players: RoomPlayer[]): RoomState {
  return {
    code: "ABC234",
    phase: "lobby",
    hostUserId: ME,
    levelId: "starter-kitchen",
    openStages: [],
    players,
    matchId: null,
  };
}

beforeEach(() => {
  useLanguage.getState().setLang("en");
  useToasts.setState({ items: [] });
  useSession.setState({
    status: "authenticated",
    user: { id: ME, username: "me", displayName: "Me", chefId: "tomato" },
    notice: null,
  });
  useRoom.setState({ room: null, status: "connected", closedNotice: null });
});

describe("from the menu to a started match", () => {
  it("creates a room, fills it, gets a refused start, then starts", async () => {
    const created = room([p(0, ME, false)]);
    mocks.create.mockImplementation(async () => {
      useRoom.getState().setRoom(created);
      return { ok: true, value: created };
    });
    mocks.setReady.mockResolvedValue({ ok: true, value: null });
    mocks.start.mockResolvedValueOnce({ ok: false, code: "players_not_ready" });
    mocks.start.mockResolvedValueOnce({ ok: true, value: null });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <RoomPhaseRouter />
        <AppRoutes />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByTestId("menu-create-room"));
    expect(await screen.findByTestId("lobby")).toBeInTheDocument();
    expect(screen.queryByTestId("lobby-start-hint")).toBeNull();
    expect(screen.getByTestId("lobby-start")).not.toHaveAttribute("aria-disabled");

    act(() => useRoom.getState().setRoom(room([p(0, ME, false), p(1, OTHER, false)])));
    expect(screen.getByTestId("lobby-slot-1")).toHaveAttribute("data-state", "filled");
    expect(screen.getByTestId("lobby-start")).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(screen.getByTestId("lobby-ready"));
    expect(mocks.setReady).toHaveBeenCalledWith(true);
    act(() => useRoom.getState().setRoom(room([p(0, ME, true), p(1, OTHER, true)])));
    expect(screen.getByTestId("lobby-start")).not.toHaveAttribute("aria-disabled");

    // The server still disagrees (for example the other player un-readied a moment ago).
    await userEvent.click(screen.getByTestId("lobby-start"));
    expect(await screen.findByTestId("lobby-error")).toHaveTextContent(
      t("error.players_not_ready"),
    );

    act(() => useRoom.getState().setRoom(room([p(0, ME, true), p(1, OTHER, true)])));
    expect(screen.queryByTestId("lobby-error")).toBeNull();
    await userEvent.click(screen.getByTestId("lobby-start"));
    expect(mocks.start).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("lobby-error")).toBeNull();
    act(() =>
      useRoom
        .getState()
        .setRoom({ ...room([p(0, ME, true), p(1, OTHER, true)]), phase: "countdown" }),
    );
    expect(await screen.findByTestId("app-loading")).toBeInTheDocument();
  });
});
