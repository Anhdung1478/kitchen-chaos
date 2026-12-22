import { act, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomState } from "../net/protocol";
import type { FakeSocket } from "../net/testing/fakeSocket";
import { useRoom } from "../state/room";
import { useSession } from "../state/session";
import { App } from "./App";
import { PATHS } from "./paths";

const created = vi.hoisted(() => [] as FakeSocket[]);

// The real socket would open a WebSocket; the app's screens are other tasks' business here.
vi.mock("../net/socket", async () => {
  const { FakeSocket } = await import("../net/testing/fakeSocket");
  return {
    createGameSocket: () => {
      const socket = new FakeSocket();
      created.push(socket);
      return socket.asGameSocket();
    },
  };
});
vi.mock("./routes", () => ({ AppRoutes: () => null }));

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};
const LOBBY: RoomState = {
  code: "ABC234",
  phase: "lobby",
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

/** Renders the app under StrictMode and waits for the bootstrap to settle as anonymous. */
async function renderApp() {
  const view = render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  await waitFor(() => expect(useSession.getState().status).toBe("anonymous"));
  return view;
}

beforeEach(() => {
  created.length = 0;
  window.history.replaceState(null, "", PATHS.menu);
  useRoom.setState({ room: null, status: "idle", closedNotice: null, roomKnown: true });
  useSession.setState({ status: "checking", unreachableReason: null, user: null, notice: null });
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({ error: { code: "unauthorized", message: "no" } }, { status: 401 }),
      ),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("App", () => {
  it("starts the connection once under StrictMode and stops it on unmount", async () => {
    const view = await renderApp();
    act(() => useSession.setState({ status: "authenticated", user: USER }));
    expect(created).toHaveLength(1);
    expect(created[0]?.connectCalls).toBe(1);
    view.unmount();
    expect(created[0]?.disconnectCalls).toBe(1);
    expect(created[0]?.listenerCount()).toBe(0);
  });

  it("mounts the phase router inside the browser router", async () => {
    await renderApp();
    act(() => useSession.setState({ status: "authenticated", user: USER }));
    const socket = created[0];
    if (!socket) throw new Error("no socket");
    act(() => socket.serverConnect());
    act(() => socket.fire("room:state", LOBBY));
    expect(window.location.pathname).toBe(PATHS.lobby);
  });
});
