import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import type { RoomPhase, RoomState } from "../net/protocol";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { PATHS } from "./paths";
import { RoomPhaseRouter } from "./RoomPhaseRouter";
import { AppRoutes } from "./routes";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};

function room(phase: RoomPhase): RoomState {
  return {
    code: "ABC234",
    phase,
    hostUserId: USER.id,
    levelId: "starter-kitchen",
    players: [
      {
        userId: USER.id,
        slot: 0,
        displayName: "Chef One",
        chefId: "tomato",
        ready: false,
        connected: true,
      },
    ],
    matchId: null,
  };
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderApp() {
  return render(
    <MemoryRouter initialEntries={[PATHS.menu]}>
      <RoomPhaseRouter />
      <AppRoutes />
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useSession.setState({ status: "authenticated", user: USER, notice: null });
  useRoom.setState({ room: null, status: "connected", closedNotice: null });
});

describe("room routes", () => {
  it.each([
    ["lobby", PATHS.lobby, "lobby"],
    ["countdown", PATHS.game, "game-placeholder"],
    ["playing", PATHS.game, "game-placeholder"],
    ["results", PATHS.results, "results-placeholder"],
  ] as const)(
    "settles on %s's screen without bouncing to the menu",
    async (phase, path, testId) => {
      renderApp();
      expect(screen.getByTestId("where")).toHaveTextContent("/");
      act(() => useRoom.getState().setRoom(room(phase)));
      expect(await screen.findByTestId(testId)).toBeInTheDocument();
      expect(screen.getByTestId("where")).toHaveTextContent(path);
    },
  );

  it("goes back to the menu when the room goes", async () => {
    renderApp();
    act(() => useRoom.getState().setRoom(room("lobby")));
    await screen.findByTestId("lobby");
    act(() => useRoom.getState().setRoom(null));
    expect(await screen.findByTestId("menu-greeting")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/$/);
  });
});
