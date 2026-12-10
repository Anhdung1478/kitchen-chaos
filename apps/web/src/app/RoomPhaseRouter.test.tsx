import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import type { RoomPhase, RoomState } from "../net/protocol";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { PATHS } from "./paths";
import { RoomPhaseRouter, routeForPhase } from "./RoomPhaseRouter";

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

/** Renders the router at `at` under StrictMode and counts every navigation it makes. */
function renderAt(at: string) {
  const router = createMemoryRouter([{ path: "*", element: <RoomPhaseRouter /> }], {
    initialEntries: [at],
  });
  const navigations: string[] = [];
  router.subscribe((state) => navigations.push(state.location.pathname));
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return { router, navigations, path: () => router.state.location.pathname };
}

beforeEach(() => {
  useRoom.setState({ room: null, status: "idle", closedNotice: null });
  useSession.setState({ status: "authenticated", user: USER, notice: null });
});

describe("routeForPhase", () => {
  it.each([
    ["lobby", PATHS.menu, PATHS.lobby],
    ["playing", PATHS.lobby, PATHS.game],
    ["countdown", PATHS.menu, PATHS.game],
    ["results", PATHS.game, PATHS.results],
    ["lobby", PATHS.settings, null],
    ["lobby", PATHS.howToPlay, null],
    ["lobby", PATHS.profile, null],
    ["lobby", PATHS.history, null],
    ["lobby", PATHS.lobby, null],
    ["playing", PATHS.game, null],
    ["results", PATHS.results, null],
    ["playing", PATHS.settings, PATHS.game],
    ["results", PATHS.profile, PATHS.results],
  ] as const)("(%s, %s) -> %s", (phase, path, expected) => {
    expect(routeForPhase(room(phase), path)).toBe(expected);
  });

  it.each([
    [PATHS.lobby, PATHS.menu],
    [PATHS.game, PATHS.menu],
    [PATHS.results, PATHS.menu],
    [PATHS.menu, null],
    [PATHS.profile, null],
    [PATHS.settings, null],
    [PATHS.login, null],
  ] as const)("(null, %s) -> %s", (path, expected) => {
    expect(routeForPhase(null, path)).toBe(expected);
  });
});

describe("RoomPhaseRouter", () => {
  it("opens the lobby when a room appears, once, with replace", () => {
    const view = renderAt(PATHS.menu);
    act(() => useRoom.getState().setRoom(room("lobby")));
    expect(view.path()).toBe(PATHS.lobby);
    expect(view.navigations).toEqual([PATHS.lobby]);
    expect(view.router.state.historyAction).toBe("REPLACE");
  });

  it("follows the phase to the game and the results", () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.lobby);
    act(() => useRoom.getState().setRoom(room("countdown")));
    expect(view.path()).toBe(PATHS.game);
    act(() => useRoom.getState().setRoom(room("playing")));
    act(() => useRoom.getState().setRoom(room("results")));
    expect(view.path()).toBe(PATHS.results);
    expect(view.navigations).toEqual([PATHS.game, PATHS.results]);
  });

  it("returns to the menu when the room goes away", () => {
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt(PATHS.game);
    act(() => useRoom.getState().setRoom(null));
    expect(view.path()).toBe(PATHS.menu);
  });

  it("corrects the path when the player navigates away from a running match", async () => {
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt(PATHS.game);
    await act(() => view.router.navigate(PATHS.settings));
    expect(view.path()).toBe(PATHS.game);
    await act(() => view.router.navigate(PATHS.profile));
    expect(view.path()).toBe(PATHS.game);
  });

  it("lets a player in the lobby browse settings", async () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.lobby);
    await act(() => view.router.navigate(PATHS.settings));
    expect(view.path()).toBe(PATHS.settings);
  });

  it("does not navigate while the session is checking", () => {
    useSession.setState({ status: "checking", user: null });
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt(PATHS.menu);
    expect(view.path()).toBe(PATHS.menu);
    expect(view.navigations).toEqual([]);
  });

  it("leaves an anonymous visitor to the route guards", () => {
    useSession.setState({ status: "anonymous", user: null });
    const view = renderAt(PATHS.lobby);
    expect(view.path()).toBe(PATHS.lobby);
    expect(view.navigations).toEqual([]);
  });

  it("navigates once the session settles", () => {
    useSession.setState({ status: "checking", user: null });
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.menu);
    act(() => useSession.setState({ status: "authenticated", user: USER }));
    expect(view.path()).toBe(PATHS.lobby);
    expect(view.navigations).toEqual([PATHS.lobby]);
  });

  it("navigates once on mount under StrictMode", () => {
    useRoom.getState().setRoom(room("results"));
    const view = renderAt(PATHS.menu);
    expect(view.path()).toBe(PATHS.results);
    expect(view.navigations).toEqual([PATHS.results]);
  });
});
