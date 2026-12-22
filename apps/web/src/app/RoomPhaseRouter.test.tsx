import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import {
  BrowserRouter,
  createMemoryRouter,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  Routes,
  type RouteObject,
} from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { ConnectionManager } from "../net/connection";
import type { RoomPhase, RoomState } from "../net/protocol";
import { FakeSocket } from "../net/testing/fakeSocket";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { PATHS } from "./paths";
import { LOOP_LIMIT, LOOP_WINDOW_MS, RoomPhaseRouter, routeForPhase } from "./RoomPhaseRouter";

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
    openStages: [],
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

/** The router's clock, moved by the tests. */
let clock = 0;
const now = (): number => clock;

/** Every path exists. */
const ALL_PATHS: RouteObject[] = [{ path: "*", element: <RoomPhaseRouter now={now} /> }];

/** The app's catch-all, giving up after 20 bounces so a redirect loop fails instead of hanging. */
function catchAll() {
  let bounces = 0;
  return function CatchAll() {
    bounces += 1;
    return bounces > 20 ? null : <Navigate to={PATHS.menu} replace />;
  };
}

/** The app's shape: the given paths, and a catch-all that sends anything else to the menu. */
function appRoutes(paths: string[]): RouteObject[] {
  const CatchAll = catchAll();
  return [
    {
      element: (
        <>
          <RoomPhaseRouter now={now} />
          <Outlet />
        </>
      ),
      children: [
        ...paths.map((path) => ({ path, element: <p>{path}</p> })),
        { path: "*", element: <CatchAll /> },
      ],
    },
  ];
}

const EVERY_PATH = [
  PATHS.menu,
  PATHS.login,
  PATHS.lobby,
  PATHS.game,
  PATHS.results,
  PATHS.settings,
  PATHS.profile,
];

/** Renders the router at the last of `at` under StrictMode and counts every navigation. */
function renderAt(at: string | string[], routes: RouteObject[] = ALL_PATHS) {
  const entries = typeof at === "string" ? [at] : at;
  const router = createMemoryRouter(routes, {
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  const navigations: string[] = [];
  router.subscribe((state) => navigations.push(state.location.pathname));
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return {
    router,
    navigations,
    path: () => router.state.location.pathname,
    count: (path: string) => navigations.filter((p) => p === path).length,
  };
}

/** One macrotask: what separates two clicks of a real player. */
async function tick(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
}

let manager: ConnectionManager | null = null;
let warn: MockInstance<Console["warn"]>;

beforeEach(() => {
  clock = 0;
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  useRoom.setState({ room: null, status: "idle", closedNotice: null, roomKnown: true });
  useSession.setState({ status: "authenticated", user: USER, notice: null });
});
afterEach(() => {
  manager?.stop();
  manager = null;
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

  it("navigates once on mount under StrictMode", () => {
    useRoom.getState().setRoom(room("results"));
    const view = renderAt(PATHS.menu);
    expect(view.path()).toBe(PATHS.results);
    expect(view.navigations).toEqual([PATHS.results]);
  });

  it("returns to the menu when the room goes away", () => {
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt(PATHS.game);
    act(() => useRoom.getState().setRoom(null));
    expect(view.path()).toBe(PATHS.menu);
  });

  it("lets a player in the lobby browse settings", async () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.lobby);
    await act(() => view.router.navigate(PATHS.settings));
    expect(view.path()).toBe(PATHS.settings);
  });

  it("follows lobby, game, results, lobby, game each time", () => {
    const view = renderAt(PATHS.menu, appRoutes(EVERY_PATH));
    for (const phase of ["lobby", "playing", "results", "lobby", "playing"] as const) {
      act(() => useRoom.getState().setRoom(room(phase)));
    }
    expect(view.navigations).toEqual([
      PATHS.lobby,
      PATHS.game,
      PATHS.results,
      PATHS.lobby,
      PATHS.game,
    ]);
  });

  it("does not navigate while the session is checking", () => {
    useSession.setState({ status: "checking", user: null });
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt(PATHS.menu);
    expect(view.navigations).toEqual([]);
  });

  it("leaves an anonymous visitor to the route guards", () => {
    useSession.setState({ status: "anonymous", user: null });
    const view = renderAt(PATHS.lobby);
    expect(view.navigations).toEqual([]);
  });

  it("navigates once the session settles", () => {
    useSession.setState({ status: "checking", user: null });
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.menu);
    act(() => useSession.setState({ status: "authenticated", user: USER }));
    expect(view.navigations).toEqual([PATHS.lobby]);
  });

  it("does not navigate while the room is unknown", () => {
    useRoom.setState({ roomKnown: false });
    const view = renderAt(PATHS.game);
    expect(view.navigations).toEqual([]);
    act(() => useRoom.setState({ roomKnown: true }));
    expect(view.navigations).toEqual([PATHS.menu]);
  });
});

describe("RoomPhaseRouter corrections", () => {
  it("corrects a player who pushes to settings during a match, spaced beyond the window", async () => {
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt(PATHS.game, appRoutes(EVERY_PATH));
    for (let i = 0; i < 5; i += 1) {
      clock += LOOP_WINDOW_MS + 1000;
      await act(() => view.router.navigate(PATHS.settings));
      expect(view.path()).toBe(PATHS.game);
    }
  });

  it("corrects a player who pushes to settings quickly, every time, because /game exists", async () => {
    // The clock stands still: all five attempts fall within one window. Each correction lands on
    // /game, which renders and stays through a timer tick, so the count is forgotten each time.
    // A sixth push in the same JavaScript task (no tick in between) is not something a player can
    // do: every click is its own task.
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt(PATHS.game, appRoutes(EVERY_PATH));
    for (let i = 0; i < 5; i += 1) {
      await act(() => view.router.navigate(PATHS.settings));
      expect(view.path()).toBe(PATHS.game);
      await tick();
    }
    expect(view.count(PATHS.game)).toBe(5);
    expect(warn).not.toHaveBeenCalled();
  });

  it("corrects the browser Back from /game to the menu", async () => {
    useRoom.getState().setRoom(room("playing"));
    const view = renderAt([PATHS.menu, PATHS.game], appRoutes(EVERY_PATH));
    await act(() => view.router.navigate(-1));
    expect(view.path()).toBe(PATHS.game);
    expect(view.navigations).toEqual([PATHS.menu, PATHS.game]);
  });

  it("corrects another component that replaces /lobby with the menu, repeatedly", async () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.lobby, appRoutes(EVERY_PATH));
    for (let i = 0; i < 4; i += 1) {
      await act(() => view.router.navigate(PATHS.menu, { replace: true }));
      expect(view.path()).toBe(PATHS.lobby);
      await tick();
    }
  });
});

describe("RoomPhaseRouter loop breaker", () => {
  it("gives up after exactly 3 redirects to a missing route, settles, and warns once", async () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.menu, appRoutes([PATHS.menu, PATHS.settings]));
    await tick();
    expect(LOOP_LIMIT).toBe(3);
    expect(view.count(PATHS.lobby)).toBe(3);
    expect(view.path()).toBe(PATHS.menu);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(`room route missing: ${PATHS.lobby}`);
    await tick();
    expect(view.count(PATHS.lobby)).toBe(3);
  });

  it("tries again once the window has passed", async () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.menu, appRoutes([PATHS.menu, PATHS.settings]));
    await tick();
    clock += LOOP_WINDOW_MS - 1;
    await act(() => view.router.navigate(PATHS.menu));
    expect(view.count(PATHS.lobby)).toBe(3);
    clock += 1;
    await act(() => view.router.navigate(PATHS.menu));
    expect(view.count(PATHS.lobby)).toBe(6);
    expect(view.path()).toBe(PATHS.menu);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("tries again after a phase change", async () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.menu, appRoutes([PATHS.menu, PATHS.game]));
    await tick();
    expect(view.count(PATHS.lobby)).toBe(3);
    act(() => useRoom.getState().setRoom(room("playing")));
    expect(view.path()).toBe(PATHS.game);
    act(() => useRoom.getState().setRoom(room("lobby")));
    await tick();
    expect(view.count(PATHS.lobby)).toBe(6);
  });

  it("tries again when roomKnown or the session status changes", async () => {
    useRoom.getState().setRoom(room("lobby"));
    const view = renderAt(PATHS.menu, appRoutes([PATHS.menu, PATHS.settings]));
    await tick();
    expect(view.count(PATHS.lobby)).toBe(3);
    act(() => useRoom.setState({ roomKnown: false }));
    act(() => useRoom.setState({ roomKnown: true }));
    await tick();
    expect(view.count(PATHS.lobby)).toBe(6);
    act(() => useSession.setState({ status: "checking" }));
    act(() => useSession.setState({ status: "authenticated" }));
    await tick();
    expect(view.count(PATHS.lobby)).toBe(9);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("gives up after 3 redirects under the browser router too", async () => {
    window.history.replaceState(null, "", PATHS.menu);
    const replaced = vi.spyOn(window.history, "replaceState");
    useRoom.getState().setRoom(room("lobby"));
    const CatchAll = catchAll();
    render(
      <StrictMode>
        <BrowserRouter>
          <RoomPhaseRouter now={now} />
          <Routes>
            <Route path={PATHS.menu} element={<p>menu</p>} />
            <Route path="*" element={<CatchAll />} />
          </Routes>
        </BrowserRouter>
      </StrictMode>,
    );
    await tick();
    const toLobby = replaced.mock.calls.filter(([, , url]) => url === PATHS.lobby);
    expect(toLobby).toHaveLength(3);
    expect(window.location.pathname).toBe(PATHS.menu);
  });
});

describe("RoomPhaseRouter with the connection manager", () => {
  function start(): FakeSocket[] {
    const sockets: FakeSocket[] = [];
    manager = new ConnectionManager({
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket.asGameSocket();
      },
    });
    manager.start();
    return sockets;
  }

  it("after a reload, stays on /game with a held room, never visiting the menu", () => {
    const [socket] = start();
    if (!socket) throw new Error("no socket");
    const view = renderAt(PATHS.game, appRoutes([PATHS.menu, PATHS.game]));
    act(() => socket.serverConnect());
    act(() => socket.fire("room:state", room("playing")));
    expect(view.path()).toBe(PATHS.game);
    expect(view.navigations).toEqual([]);
  });

  it("after a reload, goes to the menu once when the room is gone", () => {
    const [socket] = start();
    if (!socket) throw new Error("no socket");
    const view = renderAt(PATHS.game, appRoutes([PATHS.menu, PATHS.game]));
    act(() => socket.serverConnect());
    act(() => socket.fire("room:none", {}));
    expect(view.path()).toBe(PATHS.menu);
    expect(view.navigations).toEqual([PATHS.menu]);
  });

  it("brings a player back to the lobby after signing out from settings and in again", async () => {
    const sockets = start();
    const view = renderAt(PATHS.menu, appRoutes(EVERY_PATH));
    act(() => sockets[0]?.serverConnect());
    act(() => sockets[0]?.fire("room:state", room("lobby")));
    expect(view.path()).toBe(PATHS.lobby);
    await act(() => view.router.navigate(PATHS.settings));
    // Sign out from Settings; the guard replaces to the login screen.
    act(() => useSession.setState({ status: "anonymous", user: null }));
    await act(() => view.router.navigate(PATHS.login, { replace: true }));
    // Sign in; the login screen replaces to the menu; the server rejoins the same lobby.
    act(() => useSession.setState({ status: "authenticated", user: USER }));
    await act(() => view.router.navigate(PATHS.menu, { replace: true }));
    expect(view.path()).toBe(PATHS.menu);
    act(() => sockets[1]?.serverConnect());
    act(() => sockets[1]?.fire("room:state", room("lobby")));
    expect(view.path()).toBe(PATHS.lobby);
  });
});
