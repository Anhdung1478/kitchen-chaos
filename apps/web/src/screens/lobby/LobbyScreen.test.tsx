import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listStages } from "@kc/game-content";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import { api } from "../../net/api";
import type { ProfileResponse, RoomPlayer, RoomState } from "../../net/protocol";
import type { AckResult } from "../../net/roomClient";
import { useRoom } from "../../state/room";
import { useSession } from "../../state/session";
import { useToasts } from "../../state/toasts";
import { ToastHost } from "../../ui";
import { LobbyScreen } from "./LobbyScreen";

const mocks = vi.hoisted(() => ({
  setChef: vi.fn(),
  setLevel: vi.fn(),
  setReady: vi.fn(),
  start: vi.fn(),
  leave: vi.fn(),
  resync: vi.fn(),
}));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));

const t = createT("en");
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const THIRD = "33333333-3333-4333-8333-333333333333";

function player(slot: 0 | 1 | 2 | 3, userId: string, over: Partial<RoomPlayer> = {}): RoomPlayer {
  return {
    userId,
    slot,
    displayName: `Chef${slot}`,
    chefId: "tomato",
    ready: false,
    connected: true,
    ...over,
  };
}

function room(players: RoomPlayer[], over: Partial<RoomState> = {}): RoomState {
  return {
    code: "ABC234",
    phase: "lobby",
    hostUserId: ME,
    levelId: "starter-kitchen",
    openStages: listStages(),
    players,
    matchId: null,
    ...over,
  };
}

function setRoom(r: RoomState) {
  act(() => useRoom.getState().setRoom(r));
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const ok: AckResult<null> = { ok: true, value: null };

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  useLanguage.getState().setLang("en");
  useToasts.setState({ items: [] });
  useSession.setState({
    status: "authenticated",
    user: { id: ME, username: "me", displayName: "Me", chefId: "tomato" },
    notice: null,
  });
  useRoom.setState({ room: null, status: "connected", closedNotice: null });
  vi.spyOn(api, "getProfile").mockResolvedValue({
    ok: false,
    status: 0,
    code: "network",
    fields: {},
  });
  mocks.setChef.mockResolvedValue(ok);
  mocks.setLevel.mockResolvedValue(ok);
  mocks.setReady.mockResolvedValue(ok);
  mocks.start.mockResolvedValue(ok);
  mocks.leave.mockResolvedValue(ok);
  mocks.resync.mockResolvedValue({ ok: false, code: "not_in_room" });
});

function renderLobby(r: RoomState) {
  setRoom(r);
  return render(
    <MemoryRouter initialEntries={["/lobby"]}>
      <LobbyScreen />
      <ToastHost />
      <Where />
    </MemoryRouter>,
  );
}

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

const twoPlayers = () => [player(0, ME), player(1, OTHER)];

describe("LobbyScreen layout", () => {
  it("shows four slots, the host marker and the code", () => {
    renderLobby(room(twoPlayers()));
    expect(screen.getByTestId("lobby-slot-0")).toHaveAttribute("data-host", "true");
    expect(screen.getByTestId("lobby-slot-1")).toHaveAttribute("data-host", "false");
    expect(screen.getByTestId("lobby-slot-2")).toHaveAttribute("data-state", "empty");
    expect(screen.getByTestId("lobby-slot-3")).toHaveAttribute("data-state", "empty");
    expect(screen.getByTestId("lobby-code")).toHaveTextContent("ABC234");
    expect(
      screen.getByText(t("lobby.roomCodeSpoken", { code: "A B C 2 3 4" })),
    ).toBeInTheDocument();
  });

  it("shows the level name and blurb in the difficulty section", () => {
    renderLobby(room(twoPlayers()));
    const section = screen.getByTestId("lobby-difficulty");
    expect(section).toHaveTextContent(t("level.starter-kitchen"));
    expect(section).toHaveTextContent(t("levelBlurb.starter-kitchen"));
  });

  it("updates the difficulty panel when a third player joins", () => {
    renderLobby(room(twoPlayers()));
    const panel = screen.getByTestId("lobby-difficulty");
    expect(panel).toHaveAttribute("data-player-count", "2");
    setRoom(room([...twoPlayers(), player(2, THIRD)]));
    expect(screen.getByTestId("lobby-difficulty")).toHaveAttribute("data-player-count", "3");
    expect(screen.getByTestId("lobby-difficulty")).toHaveTextContent("With 3 chefs");
  });

  it("renders nothing without a room", () => {
    render(<LobbyScreen />, { wrapper: MemoryRouter });
    expect(screen.queryByTestId("lobby")).toBeNull();
  });
});

describe("the look that follows the room", () => {
  it("counts the team, and names the chosen chef once under the portraits", () => {
    renderLobby(room(twoPlayers()));
    expect(screen.getByRole("heading", { name: `${t("results.team")} · 2/4` })).toBeInTheDocument();
    expect(screen.getAllByText("Chef Tomato")).toHaveLength(1);
  });

  it("greys a chef another player wears, which can still be picked, but never one's own", async () => {
    renderLobby(room([player(0, ME), player(1, OTHER, { chefId: "basil" }), player(2, THIRD)]));
    const worn = (id: string) =>
      screen.getByTestId(`lobby-chef-${id}`).querySelector("[data-worn]");
    expect(worn("basil")).not.toBeNull();
    expect(worn("tomato")).toBeNull();
    expect(worn("mango")).toBeNull();
    await userEvent.click(screen.getByTestId("lobby-chef-basil"));
    expect(mocks.setChef).toHaveBeenCalledExactlyOnceWith("basil");
  });

  it("has one vermilion button at a time", () => {
    const looks = () =>
      ["lobby-ready", "lobby-start"].map((id) => {
        const button = screen.getByTestId(id);
        const name = ["primary", "ready", "secondary"].find((v) => button.classList.contains(v));
        return button.hasAttribute("aria-disabled") ? "off" : name;
      });
    renderLobby(room([player(0, ME)]));
    expect(looks()).toEqual(["secondary", "primary"]);
    setRoom(room(twoPlayers()));
    expect(looks()).toEqual(["primary", "off"]);
    setRoom(room([player(0, ME, { ready: true }), player(1, OTHER)]));
    expect(looks()).toEqual(["ready", "off"]);
    setRoom(room([player(0, ME, { ready: true }), player(1, OTHER, { ready: true })]));
    expect(looks()).toEqual(["ready", "primary"]);
  });

  it("stands before the kitchen of the chosen stage's chapter", () => {
    renderLobby(room(twoPlayers()));
    expect(screen.getByTestId("backdrop")).toHaveAttribute("data-chapter", "starter-kitchen");
    setRoom(room(twoPlayers(), { levelId: "wide-water" }));
    expect(screen.getByTestId("backdrop")).toHaveAttribute("data-chapter", "floating-restaurant");
  });

  it("opens the settings without leaving the room", async () => {
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-settings"));
    expect(screen.getByTestId("where")).toHaveTextContent("/settings");
    expect(mocks.leave).not.toHaveBeenCalled();
  });
});

describe("host-only rules", () => {
  it("lets a non-host look at the maps but not change them", async () => {
    renderLobby(room(twoPlayers(), { hostUserId: OTHER }));
    const level = screen.getByTestId("lobby-level-frying-corner");
    expect(level).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(level);
    expect(mocks.setLevel).not.toHaveBeenCalled();
    expect(screen.getByTestId("lobby-start")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("lobby-start-hint")).toHaveTextContent(t("lobby.waitingForHost"));
    expect(screen.getByText(t("lobby.hostPicksMap"))).toBeInTheDocument();
  });

  it("lets the host pick a map, once", async () => {
    const d = deferred<AckResult<null>>();
    mocks.setLevel.mockReturnValue(d.promise);
    renderLobby(room(twoPlayers()));
    const level = screen.getByTestId("lobby-level-frying-corner");
    expect(level).not.toHaveAttribute("aria-disabled");
    await userEvent.dblClick(level);
    expect(mocks.setLevel).toHaveBeenCalledExactlyOnceWith("frying-corner");
    expect(level).toHaveAttribute("aria-disabled", "true");
    await act(async () => d.resolve(ok));
    expect(level).not.toHaveAttribute("aria-disabled");
  });

  it("hands the controls to the next player when the host leaves, without a remount", async () => {
    renderLobby(room([player(0, ME), player(1, OTHER)], { hostUserId: OTHER }));
    const level = screen.getByTestId("lobby-level-frying-corner");
    expect(level).toHaveAttribute("aria-disabled", "true");
    setRoom(room([player(1, ME, { slot: 1 })], { hostUserId: ME }));
    expect(screen.getByTestId("lobby-level-frying-corner")).toBe(level);
    expect(level).not.toHaveAttribute("aria-disabled");
    expect(screen.getByTestId("lobby-slot-1")).toHaveAttribute("data-host", "true");
    expect(screen.queryByTestId("lobby-start-hint")).toBeNull();
    expect(screen.getByTestId("lobby-start")).not.toHaveAttribute("aria-disabled");
    setRoom(room([player(0, OTHER), player(1, ME)], { hostUserId: OTHER }));
    expect(level).toHaveAttribute("aria-disabled", "true");
  });

  it("lets a host who is alone start at once, and asks for ready when somebody joins", async () => {
    renderLobby(room([player(0, ME)]));
    const start = screen.getByTestId("lobby-start");
    expect(start).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByTestId("lobby-start-hint")).toBeNull();
    expect(screen.getByTestId("lobby-difficulty")).toHaveAttribute("data-player-count", "1");
    await userEvent.click(start);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.setReady).not.toHaveBeenCalled();
    setRoom(room(twoPlayers()));
    expect(start).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("lobby-start-hint")).toHaveTextContent(t("lobby.startNeedReady"));
  });

  it("lets nobody get ready or start while the connection is gone", () => {
    const r = room([player(0, ME, { ready: true })]);
    renderLobby(r);
    expect(screen.getByTestId("lobby-start")).not.toHaveAttribute("aria-disabled");

    act(() => useRoom.getState().setStatus("reconnecting"));
    expect(screen.getByTestId("lobby-ready")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("lobby-start")).toHaveAttribute("aria-disabled", "true");

    act(() => useRoom.getState().setStatus("connected"));
    expect(screen.getByTestId("lobby-ready")).not.toHaveAttribute("aria-disabled");
    expect(screen.getByTestId("lobby-start")).not.toHaveAttribute("aria-disabled");
  });

  it("makes a lone host wait for a guest who is reconnecting, until their slot is free", () => {
    renderLobby(room([player(0, ME), player(1, OTHER, { connected: false })]));
    const start = screen.getByTestId("lobby-start");
    expect(start).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("lobby-start-hint")).toHaveTextContent(
      "Your teammate is reconnecting. Wait a moment.",
    );
    setRoom(room([player(0, ME)]));
    expect(start).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByTestId("lobby-start-hint")).toBeNull();
  });

  it("enables Start only when two connected players are ready, and shows a refused start", async () => {
    const d = deferred<AckResult<null>>();
    mocks.start.mockReturnValue(d.promise);
    renderLobby(room([player(0, ME, { ready: true }), player(1, OTHER)]));
    const start = screen.getByTestId("lobby-start");
    expect(start).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("lobby-start-hint")).toHaveTextContent(t("lobby.startNeedReady"));
    await userEvent.click(start);
    expect(mocks.start).not.toHaveBeenCalled();

    setRoom(room([player(0, ME, { ready: true }), player(1, OTHER, { ready: true })]));
    expect(start).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByTestId("lobby-start-hint")).toBeNull();
    await userEvent.dblClick(start);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(start).toHaveAttribute("aria-busy", "true");
    await act(async () => d.resolve({ ok: false, code: "players_not_ready" }));
    expect(await screen.findByTestId("lobby-error")).toHaveTextContent(
      t("error.players_not_ready"),
    );
    expect(
      within(screen.getByTestId("toast")).getByText(t("error.players_not_ready")),
    ).toBeInTheDocument();
  });

  it("does not wait for a disconnected unready player", () => {
    renderLobby(
      room([
        player(0, ME, { ready: true }),
        player(1, OTHER, { ready: true }),
        player(2, THIRD, { connected: false }),
      ]),
    );
    expect(screen.getByTestId("lobby-start")).not.toHaveAttribute("aria-disabled");
  });
});

describe("while the match starts", () => {
  const marks = () =>
    [0, 1].map((slot) => screen.getByTestId(`lobby-slot-${slot}`).getAttribute("data-ready"));
  const held = () =>
    ["lobby-leave", "lobby-ready", "lobby-start"].map(
      (id) => screen.getByTestId(id).getAttribute("aria-disabled") === "true",
    );
  const readyRoom = (over: Partial<RoomState> = {}) =>
    room([player(0, ME, { ready: true }), player(1, OTHER, { ready: true })], over);
  /** What the server sends as the match begins: it has cleared the ready marks. */
  const begun = (over: Partial<RoomState> = {}) =>
    room(twoPlayers(), { phase: "countdown", matchId: THIRD, ...over });

  it("keeps the ready marks and holds the buttons from the accepted start on", async () => {
    const d = deferred<AckResult<null>>();
    mocks.start.mockReturnValue(d.promise);
    renderLobby(readyRoom());
    const before = marks();
    const readyText = screen.getByTestId("lobby-ready").textContent;
    expect(before).toEqual(["true", "true"]);
    expect(held()).toEqual([false, false, false]);
    await userEvent.click(screen.getByTestId("lobby-start"));
    setRoom(begun());
    expect(marks()).toEqual(before);
    await act(async () => d.resolve(ok));
    setRoom(begun({ phase: "playing" }));
    expect(marks()).toEqual(before);
    expect(held()).toEqual([true, true, true]);
    expect(screen.getByTestId("lobby-ready").textContent).toBe(readyText);
    expect(screen.queryByTestId("lobby-start-hint")).toBeNull();
    await userEvent.click(screen.getByTestId("lobby-ready"));
    expect(mocks.setReady).not.toHaveBeenCalled();
  });

  it("keeps a guest's lobby too, and says nothing of marks that went", () => {
    renderLobby(readyRoom({ hostUserId: OTHER }));
    setRoom(begun({ hostUserId: OTHER }));
    expect(marks()).toEqual(["true", "true"]);
    expect(held()).toEqual([true, true, true]);
    expect(screen.getByTestId("lobby-announcer")).toHaveTextContent(/^$/);
  });

  it("stays live after a refused start", async () => {
    mocks.start.mockResolvedValue({ ok: false, code: "players_not_ready" });
    renderLobby(readyRoom());
    await userEvent.click(screen.getByTestId("lobby-start"));
    expect(await screen.findByTestId("lobby-error")).toBeInTheDocument();
    expect(held()).toEqual([false, false, false]);
    setRoom(room([player(0, ME, { ready: true }), player(1, OTHER)]));
    expect(marks()).toEqual(["true", "false"]);
  });

  it("is live again at once when the match does not begin", () => {
    renderLobby(readyRoom());
    setRoom(begun());
    setRoom(room(twoPlayers()));
    expect(marks()).toEqual(["false", "false"]);
    expect(held()).toEqual([false, false, true]);
    setRoom(begun());
    act(() => useRoom.getState().setRoom(null));
    expect(screen.queryByTestId("lobby")).toBeNull();
  });
});

describe("own chef and ready state", () => {
  it("sets the chef, highlighting it at once and keeping it for the server's state", async () => {
    const d = deferred<AckResult<null>>();
    mocks.setChef.mockReturnValue(d.promise);
    renderLobby(room(twoPlayers()));
    expect(screen.getByTestId("lobby-chef-tomato")).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByTestId("lobby-chef-basil"));
    expect(mocks.setChef).toHaveBeenCalledExactlyOnceWith("basil");
    expect(screen.getByTestId("lobby-chef-basil")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("lobby-chef-basil")).toHaveAttribute("aria-disabled", "true");
    await act(async () => d.resolve(ok));
    expect(screen.getByTestId("lobby-chef-basil")).toHaveAttribute("aria-selected", "true");
    setRoom(room([player(0, ME, { chefId: "basil" }), player(1, OTHER)]));
    expect(screen.getByTestId("lobby-chef-basil")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("lobby-chef-tomato")).toHaveAttribute("aria-selected", "false");
  });

  it("reverts the chef and shows the error when it is refused", async () => {
    mocks.setChef.mockResolvedValue({ ok: false, code: "invalid_chef" });
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-chef-basil"));
    expect(await screen.findByTestId("lobby-chef-error")).toHaveTextContent(
      t("error.invalid_chef"),
    );
    expect(screen.getByTestId("lobby-chef-tomato")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("lobby-chef-basil")).toHaveAttribute("aria-selected", "false");
  });

  it("toggles the ready flag of the player only", async () => {
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-ready"));
    expect(mocks.setReady).toHaveBeenLastCalledWith(true);
    setRoom(room([player(0, ME, { ready: true }), player(1, OTHER)]));
    expect(screen.getByTestId("lobby-ready")).toHaveTextContent(t("lobby.setNotReady"));
    await userEvent.click(screen.getByTestId("lobby-ready"));
    expect(mocks.setReady).toHaveBeenLastCalledWith(false);
  });

  it("shows a refused ready request near the buttons", async () => {
    mocks.setReady.mockResolvedValue({ ok: false, code: "wrong_phase" });
    mocks.resync.mockResolvedValue({ ok: false, code: "timeout" });
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-ready"));
    expect(await screen.findByTestId("lobby-error")).toHaveTextContent(t("error.wrong_phase"));
  });
});

describe("leave, copy and announcements", () => {
  it("leaves once and shows a failure", async () => {
    const d = deferred<AckResult<null>>();
    mocks.leave.mockReturnValue(d.promise);
    renderLobby(room(twoPlayers()));
    await userEvent.dblClick(screen.getByTestId("lobby-leave"));
    expect(mocks.leave).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve({ ok: false, code: "offline" }));
    expect(await screen.findByTestId("lobby-error")).toHaveTextContent(t("error.offline"));
  });

  it("copies the code and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-copy"));
    expect(writeText).toHaveBeenCalledWith("ABC234");
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("lobby.codeCopied")),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("does not throw when there is no clipboard", async () => {
    renderLobby(room(twoPlayers()));
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    await userEvent.click(screen.getByTestId("lobby-copy"));
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("lobby.copyFailed")),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("does not throw when the clipboard refuses the write", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-copy"));
    expect(writeText).toHaveBeenCalledWith("ABC234");
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("lobby.copyFailed")),
    ).toBeInTheDocument();
    expect(screen.queryByText(t("lobby.codeCopied"))).toBeNull();
    vi.unstubAllGlobals();
  });

  it("announces joins, ready flags, disconnects and a new host, but not the first state", () => {
    renderLobby(room(twoPlayers()));
    const live = screen.getByTestId("lobby-announcer");
    expect(live).toHaveTextContent("");
    setRoom(room([...twoPlayers(), player(2, THIRD)]));
    expect(live).toHaveTextContent(t("lobby.announce.joined", { name: "Chef2" }));
    setRoom(room([player(0, ME), player(1, OTHER, { ready: true }), player(2, THIRD)]));
    expect(live).toHaveTextContent(t("lobby.announce.ready", { name: "Chef1" }));
    setRoom(
      room([
        player(0, ME),
        player(1, OTHER, { ready: true }),
        player(2, THIRD, { connected: false }),
      ]),
    );
    expect(live).toHaveTextContent(t("lobby.announce.disconnected", { name: "Chef2" }));
    setRoom(
      room([player(1, OTHER, { ready: true }), player(2, THIRD, { connected: false })], {
        hostUserId: OTHER,
      }),
    );
    expect(live).toHaveTextContent(
      `${t("lobby.announce.left", { name: "Chef0" })} ${t("lobby.announce.newHost", { name: "Chef1" })}`,
    );
  });

  it("shows the lobby in Vietnamese", () => {
    useLanguage.getState().setLang("vi");
    renderLobby(room(twoPlayers()));
    expect(screen.getByTestId("lobby-start")).toHaveTextContent(createT("vi")("lobby.start"));
  });
});

describe("pickers by keyboard", () => {
  it("moves focus with the arrow keys, wraps, and picks with Enter", async () => {
    renderLobby(room(twoPlayers()));
    const tomato = screen.getByTestId("lobby-chef-tomato");
    tomato.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByTestId("lobby-chef-basil")).toHaveFocus();
    expect(mocks.setChef).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByTestId("lobby-chef-peach")).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(tomato).toHaveFocus();
    await userEvent.keyboard("{End}{Enter}");
    expect(mocks.setChef).toHaveBeenCalledWith("peach");
    expect(screen.getByTestId("lobby-chef-peach")).toHaveAttribute("tabindex", "0");
  });

  it("has one tab stop per list and names the lists", () => {
    renderLobby(room(twoPlayers()));
    expect(screen.getByRole("listbox", { name: t("lobby.chooseChef") })).toBeInTheDocument();
    expect(screen.getByRole("listbox", { name: t("lobby.map") })).toBeInTheDocument();
    const chefs = screen.getAllByRole("option", {
      name: /Chef (Tomato|Basil|Blueberry|Mango|Taro|Peach)/,
    });
    expect(chefs.filter((c) => c.getAttribute("tabindex") === "0")).toHaveLength(1);
  });
});

describe("picker activation", () => {
  it("sends exactly one request for Enter and for Space, and none while one is pending", async () => {
    const d = deferred<AckResult<null>>();
    mocks.setLevel.mockReturnValue(d.promise);
    renderLobby(room(twoPlayers()));
    const level = screen.getByTestId("lobby-level-frying-corner");
    level.focus();
    await userEvent.keyboard("{Enter}");
    expect(mocks.setLevel).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(mocks.setLevel).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve(ok));
    await userEvent.keyboard(" ");
    expect(mocks.setLevel).toHaveBeenCalledTimes(2);
    expect(mocks.setLevel).toHaveBeenLastCalledWith("frying-corner");
  });
});

describe("a host change while a request is in flight", () => {
  it("shows the not_host message of a refused level change", async () => {
    const d = deferred<AckResult<null>>();
    mocks.setLevel.mockReturnValue(d.promise);
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-level-frying-corner"));
    setRoom(room(twoPlayers(), { hostUserId: OTHER }));
    await act(async () => d.resolve({ ok: false, code: "not_host" }));
    expect(screen.getByTestId("lobby-level-error")).toHaveTextContent(t("error.not_host"));
    expect(screen.getByTestId("lobby-level-frying-corner")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

describe("a lobby that is behind the server", () => {
  const cases = [
    ["ready", "lobby-ready", "setReady"],
    ["start", "lobby-start", "start"],
    ["leave", "lobby-leave", "leave"],
  ] as const;
  const readyRoom = () => room([player(0, ME, { ready: true }), player(1, OTHER, { ready: true })]);

  it.each(cases)(
    "%s answered not_in_room: a resync that finds the room updates the lobby",
    async (_n, id, fn) => {
      mocks[fn].mockResolvedValue({ ok: false, code: "not_in_room" });
      mocks.resync.mockImplementation(async () => {
        const fresh = room([
          player(0, ME, { ready: true }),
          player(1, OTHER, { ready: true }),
          player(2, THIRD),
        ]);
        useRoom.getState().setRoom(fresh);
        return { ok: true, value: { room: fresh, keyframe: null } };
      });
      renderLobby(readyRoom());
      await userEvent.click(screen.getByTestId(id));
      expect(await screen.findByTestId("lobby-slot-2")).toHaveAttribute("data-state", "filled");
      expect(mocks.resync).toHaveBeenCalledTimes(1);
      expect(useRoom.getState().room).not.toBeNull();
    },
  );

  it.each(cases)("%s answered not_in_room: a failed resync clears the room", async (_n, id, fn) => {
    mocks[fn].mockResolvedValue({ ok: false, code: "not_in_room" });
    renderLobby(readyRoom());
    await userEvent.click(screen.getByTestId(id));
    await vi.waitFor(() => expect(useRoom.getState().room).toBeNull());
    expect(mocks.resync).toHaveBeenCalledTimes(1);
  });

  it("wrong_phase asks once; a resync that fails by timeout leaves the room in place", async () => {
    mocks.setReady.mockResolvedValue({ ok: false, code: "wrong_phase" });
    mocks.resync.mockResolvedValue({ ok: false, code: "timeout" });
    renderLobby(twoPlayersRoom());
    await userEvent.click(screen.getByTestId("lobby-ready"));
    await vi.waitFor(() => expect(mocks.resync).toHaveBeenCalledTimes(1));
    expect(useRoom.getState().room).not.toBeNull();
    expect(await screen.findByTestId("lobby-error")).toHaveTextContent(t("error.wrong_phase"));
  });

  it("wrong_phase with a resync that says there is no room clears it", async () => {
    mocks.setReady.mockResolvedValue({ ok: false, code: "wrong_phase" });
    renderLobby(twoPlayersRoom());
    await userEvent.click(screen.getByTestId("lobby-ready"));
    await vi.waitFor(() => expect(useRoom.getState().room).toBeNull());
  });

  it.each([
    ["timeout", "error.timeout"],
    ["invalid_payload", "error.invalid_payload"],
  ] as const)("%s shows its message, does not resync and keeps the room", async (code, key) => {
    mocks.start.mockResolvedValue({ ok: false, code });
    renderLobby(readyRoom());
    await userEvent.click(screen.getByTestId("lobby-start"));
    expect(await screen.findByTestId("lobby-error")).toHaveTextContent(t(key));
    expect(mocks.resync).not.toHaveBeenCalled();
    expect(useRoom.getState().room).not.toBeNull();
  });
});

function twoPlayersRoom() {
  return room(twoPlayers());
}

describe("stale errors", () => {
  it("drops the start error when the next room state arrives", async () => {
    mocks.start.mockResolvedValue({ ok: false, code: "players_not_ready" });
    renderLobby(room([player(0, ME, { ready: true }), player(1, OTHER, { ready: true })]));
    await userEvent.click(screen.getByTestId("lobby-start"));
    expect(await screen.findByTestId("lobby-error")).toBeInTheDocument();
    setRoom(room([player(0, ME, { ready: true }), player(1, OTHER, { ready: true })]));
    expect(screen.queryByTestId("lobby-error")).toBeNull();
  });

  it("drops the level error when the level changes and the chef error when the chef does", async () => {
    mocks.setLevel.mockResolvedValue({ ok: false, code: "invalid_level" });
    mocks.setChef.mockResolvedValue({ ok: false, code: "invalid_chef" });
    renderLobby(room(twoPlayers()));
    await userEvent.click(screen.getByTestId("lobby-level-frying-corner"));
    await userEvent.click(screen.getByTestId("lobby-chef-basil"));
    expect(await screen.findByTestId("lobby-level-error")).toBeInTheDocument();
    expect(await screen.findByTestId("lobby-chef-error")).toBeInTheDocument();
    setRoom(
      room([player(0, ME, { chefId: "mango" }), player(1, OTHER)], { levelId: "frying-corner" }),
    );
    expect(screen.queryByTestId("lobby-level-error")).toBeNull();
    expect(screen.queryByTestId("lobby-chef-error")).toBeNull();
  });
});

describe("looking through another chapter", () => {
  it.each([
    ["the host", ME],
    ["a guest", OTHER],
  ])("shows %s its kitchen as a look, and chooses nothing", async (_, hostUserId) => {
    renderLobby(room(twoPlayers(), { hostUserId }));
    const preview = () => screen.getByTestId("lobby-preview");
    const panel = within(screen.getByTestId("lobby-difficulty"));
    expect(preview()).toHaveAttribute("data-chapter", "starter-kitchen");
    expect(screen.queryByTestId("lobby-looking")).toBeNull();
    expect(panel.queryByText(t("lobby.chosenStage"))).toBeNull();

    await userEvent.click(screen.getByTestId("lobby-chapter-busy-street"));
    expect(preview()).toHaveAttribute("data-chapter", "busy-street");
    expect(screen.getByTestId("lobby-looking")).toHaveTextContent(
      t("lobby.lookingAt", { stage: `4-1 ${t("level.street-corner")}` }),
    );
    expect(panel.getByRole("heading", { level: 3 })).toHaveAccessibleName(
      `1-3 ${t("level.starter-kitchen")}`,
    );
    expect(panel.getByText(t("lobby.chosenStage"))).toBeInTheDocument();
    expect(mocks.setLevel).not.toHaveBeenCalled();

    setRoom(room(twoPlayers(), { hostUserId, levelId: "ash-rain" }));
    expect(preview()).toHaveAttribute("data-chapter", "volcano-rim");
    expect(screen.getByTestId("lobby-minimap-ash-rain")).toBeInTheDocument();
    expect(screen.queryByTestId("lobby-looking")).toBeNull();
    expect(panel.queryByText(t("lobby.chosenStage"))).toBeNull();
  });
});

describe("level handling", () => {
  it("shows an unknown level id without a map and does not crash", () => {
    renderLobby(room(twoPlayers(), { levelId: "from-the-future" }));
    expect(screen.getByTestId("lobby-difficulty")).toHaveTextContent("from-the-future");
    expect(screen.getByTestId("lobby-level-from-the-future")).toBeInTheDocument();
    expect(screen.queryByTestId("lobby-minimap-from-the-future")).toBeNull();
  });

  it("links the host-picks hint to the disabled list", () => {
    renderLobby(room(twoPlayers(), { hostUserId: OTHER }));
    const list = screen.getByTestId("lobby-level-list");
    expect(list).toHaveAccessibleDescription(
      `${t("lobby.hostPicksMap")} ${t("lobby.starsOwnLocksHost")}`,
    );
  });

  it("announces a level change to a player who is not the host, but not to the host", () => {
    renderLobby(room(twoPlayers(), { hostUserId: OTHER }));
    setRoom(room(twoPlayers(), { hostUserId: OTHER, levelId: "frying-corner" }));
    expect(screen.getByTestId("lobby-announcer")).toHaveTextContent(
      t("lobby.announce.levelChanged", { level: "1-2 Frying Corner" }),
    );
  });

  it("leaves the announcement to the toast when the stage changed because the host did", () => {
    renderLobby(room(twoPlayers(), { hostUserId: OTHER }));
    setRoom(room([player(0, ME), player(2, THIRD)], { hostUserId: THIRD, levelId: "first-grill" }));
    expect(screen.getByTestId("lobby-announcer")).toHaveTextContent("Chef2 is now the host.");
    expect(screen.getByTestId("lobby-announcer")).not.toHaveTextContent("First Grill");
  });

  it("says whose stars and locks these are in a group, and nothing to a player who is alone", () => {
    renderLobby(room(twoPlayers(), { hostUserId: OTHER }));
    expect(screen.getByText(t("lobby.starsOwnLocksHost"))).toBeInTheDocument();
    setRoom(room(twoPlayers()));
    expect(screen.getByText(t("lobby.starsOwn"))).toBeInTheDocument();
    setRoom(room([player(0, ME)]));
    expect(screen.queryByText(t("lobby.starsOwn"))).toBeNull();
  });

  it("puts the player's own stars from the profile on the stage cards", async () => {
    vi.spyOn(api, "getProfile").mockResolvedValue({
      ok: true,
      data: {
        profile: {} as ProfileResponse["profile"],
        levelProgress: [
          { levelId: "first-grill", bestScore: 90, bestStars: 2, matchesCompleted: 1 },
        ],
        openStages: [],
      },
    });
    renderLobby(room(twoPlayers()));
    expect(await screen.findByTestId("lobby-stars-first-grill")).toHaveAttribute("data-stars", "2");
    expect(screen.getByTestId("lobby-stars-frying-corner")).toHaveAttribute("data-stars", "0");
    expect(screen.getByTestId("lobby-chapter-starter-kitchen")).toHaveAccessibleName(
      /2 of 9 stars/,
    );
  });

  it("does not announce a level change to the host", () => {
    renderLobby(room(twoPlayers()));
    setRoom(room(twoPlayers(), { levelId: "frying-corner" }));
    expect(screen.getByTestId("lobby-announcer")).toHaveTextContent("");
  });
});

describe("the lobby's frame", () => {
  const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), "utf8");
  const rule = (css: string, selector: string) =>
    new RegExp(`(?:^|\\n)${selector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

  it("fills the window without a page scrollbar: the columns shrink, the row of buttons does not", () => {
    renderLobby(room(twoPlayers()));
    expect(screen.getByRole("main").className).toContain("fill");
    const css = read("./LobbyScreen.module.css");
    expect(rule(css, "\\.screen")).toMatch(/grid-template-rows:\s*minmax\(0, 1fr\) auto/);
    for (const box of ["\\.screen", "\\.columns", "\\.side", "\\.chefs", "\\.stage"])
      expect(rule(css, box), box).toMatch(/min-height:\s*0/);
    expect(rule(css, "\\.actions")).toMatch(/height:\s*4\.25rem/);
  });

  it("scrolls the columns, never the page, in a window smaller than 1024x576", () => {
    expect(read("./LobbyScreen.module.css")).toMatch(
      /@media \(max-width: 1023px\), \(max-height: 575px\)\s*\{\s*\.columns\s*\{[^}]*overflow-y:\s*auto/,
    );
  });

  it("lays a chef slot out as a row of portrait and text in every window, a long name cut", () => {
    const css = read("../../ui/PlayerSlot.module.css");
    const slot = rule(css, "\\.slot");
    expect(slot).toMatch(/display:\s*flex/);
    expect(slot).not.toMatch(/flex-direction/);
    const name = rule(css, "\\.name");
    expect(name).toMatch(/text-overflow:\s*ellipsis/);
    expect(name).toMatch(/overflow:\s*hidden/);
    expect(name).toMatch(/white-space:\s*nowrap/);
    expect(css).not.toMatch(/text-overflow:\s*(clip|unset|initial)/);
    expect(rule(css, "\\.body")).toMatch(/max-width:\s*100%/);
  });

  it("never lets the difficulty panel scroll inside itself, so no dish is hidden", () => {
    const css = read("./DifficultyPanel.module.css");
    for (const box of ["\\.panel", "\\.offer", "\\.menu"])
      expect(rule(css, box), box).not.toMatch(/max-height|overflow/);
    expect(rule(css, "\\.panel")).toMatch(/grid-template-columns:\s*minmax\(0, 1\.02fr\) minmax/);
  });

  it("puts the start hint in the button row, so it takes no row of its own", () => {
    renderLobby(room([player(0, ME, { ready: true }), player(1, OTHER)]));
    const hint = screen.getByTestId("lobby-start-hint");
    expect(hint.parentElement).toBe(screen.getByTestId("lobby-start").parentElement);
  });

  it("shows a start or ready error in the button row, in the hint's place, so it is on screen", () => {
    const css = read("./LobbyScreen.module.css");
    expect(css).toMatch(/\.actions \.error\s*\{[^}]*flex:\s*1 1 8rem/);
    expect(css).toMatch(/\.hint\[hidden\]\s*\{[^}]*display:\s*none/);
  });

  it("puts the stars-and-locks line and the host-picks line in one row beside the stage heading", () => {
    renderLobby(room(twoPlayers(), { hostUserId: OTHER }));
    const row = screen.getByText(t("lobby.hostPicksMap")).parentElement;
    expect(row).toBe(screen.getByText(t("lobby.starsOwnLocksHost")).parentElement);
    expect(row?.parentElement).toContainElement(
      screen.getByRole("heading", { name: t("lobby.map") }),
    );
  });

  it("still has every part of the lobby the tests and the end-to-end suite rely on", () => {
    renderLobby(room(twoPlayers()));
    for (const id of [
      "lobby",
      "lobby-code",
      "lobby-slot-0",
      "lobby-difficulty",
      "lobby-difficulty-menu",
    ])
      expect(screen.getByTestId(id)).toBeInTheDocument();
  });

  it.each(["ChefPicker", "DifficultyPanel", "LevelPicker", "LobbyScreen", "OptionList"])(
    "%s has no blur, no pill and no hard drop edge",
    (name) => {
      const css = read(`./${name}.module.css`);
      expect(css).not.toMatch(/backdrop-filter|blur\(/);
      expect(css).not.toMatch(/border-radius:\s*(9{3}|[1-9]\d)px/);
      expect(css).not.toMatch(/\b0 [\d.]+(px|rem) 0 (var|rgb|#)/);
    },
  );
});
