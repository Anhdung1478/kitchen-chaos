import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listStages } from "@kc/game-content";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import type { MatchResult, RoomPlayer, RoomState } from "../../net/protocol";
import { useMatchHud } from "../../state/matchHud";
import { useRoom } from "../../state/room";
import { useSession } from "../../state/session";
import { useToasts } from "../../state/toasts";
import { ToastHost } from "../../ui";
import { ResultsScreen } from "./ResultsScreen";

const mocks = vi.hoisted(() => ({
  restart: vi.fn(),
  backToLobby: vi.fn(),
  leave: vi.fn(),
  setLevel: vi.fn(),
  resync: vi.fn(),
  playSound: vi.fn(),
}));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));
vi.mock("../../game/audioBridge", () => ({ playSound: mocks.playSound }));

const t = createT("en");
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const F1 = "f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1";
const F2 = "f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2";
const OTHER_MATCH = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const GONE = "33333333-3333-4333-8333-333333333333";
const MATCH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function player(slot: 0 | 1 | 2 | 3, userId: string): RoomPlayer {
  return {
    userId,
    slot,
    displayName: `Chef${slot}`,
    chefId: "tomato",
    ready: false,
    connected: true,
  };
}

function setRoom(hostUserId: string, matchId: string | null = MATCH) {
  const r: RoomState = {
    code: "ABC234",
    phase: "results",
    hostUserId,
    levelId: "starter-kitchen",
    openStages: [],
    players: [player(0, ME), player(1, OTHER)],
    matchId,
  };
  useRoom.getState().setRoom(r);
  useRoom.getState().setStatus("connected");
}

function result(stars: 0 | 1 | 2 | 3, matchId = MATCH): MatchResult {
  const stats = {
    ordersDelivered: 3,
    itemsChopped: 4,
    itemsCooked: 2,
    dishesWashed: 1,
    itemsThrown: 0,
  };
  return {
    matchId,
    levelId: "starter-kitchen",
    playerCount: 2,
    score: 200,
    stars,
    starThresholds: [100, 200, 300],
    ordersCompleted: 5,
    ordersFailed: 1,
    tipsTotal: 20,
    bestCombo: 3,
    players: [
      { userId: ME, slot: 0, chefId: "tomato", displayName: "Chef0", stats },
      { userId: GONE, slot: 2, chefId: "basil", displayName: "Gỗ Mun", stats },
    ],
  };
}

function setUser() {
  useSession.setState({
    user: { id: ME, username: "me", displayName: "Me" },
  } as Partial<ReturnType<typeof useSession.getState>>);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.restart.mockResolvedValue({ ok: true, data: null });
  mocks.backToLobby.mockResolvedValue({ ok: true, data: null });
  mocks.leave.mockResolvedValue({ ok: true, data: null });
  mocks.setLevel.mockResolvedValue({ ok: true, value: null });
  useMatchHud.getState().reset();
  useToasts.setState({ items: [] });
  setUser();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ResultsScreen", () => {
  it("keeps showing the result while the room is already back in the lobby", () => {
    setRoom(ME);
    useMatchHud.setState({ result: result(2) });
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-score")).toHaveTextContent("200");
    const { room } = useRoom.getState();
    act(() =>
      useRoom.getState().setRoom({ ...(room as RoomState), phase: "lobby", matchId: null }),
    );
    expect(screen.getByTestId("results-score")).toHaveTextContent("200");
    act(() => useRoom.getState().setRoom(null));
    expect(screen.getByTestId("results-score")).toHaveTextContent("200");
    expect(screen.getByTestId("results-play-again")).toBeInTheDocument();
  });

  it("shows a 2-star result to the host and restarts on Play again", async () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-stars").dataset.stars).toBe("2");
    expect(screen.getByTestId("results-score").textContent).toBe("200");
    expect(screen.getByRole("heading", { name: t("results.won") })).toBeTruthy();
    expect(screen.getByText(t("results.headline.2"))).toBeTruthy();
    const again = screen.getByTestId("results-play-again");
    expect((again as HTMLButtonElement).disabled).toBe(false);
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(again);
    expect(mocks.restart).toHaveBeenCalledTimes(1);
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByTestId("results-back-to-lobby"));
    expect(mocks.backToLobby).toHaveBeenCalledTimes(1);
  });

  it("lets a player who is alone play again, and says why when a teammate is away", async () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: { ...result(2), playerCount: 1 } });
    render(
      <>
        <ResultsScreen />
        <ToastHost />
      </>,
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByTestId("results-play-again"));
    expect(mocks.restart).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("toast")).toBeNull();

    mocks.restart.mockResolvedValue({ ok: false, code: "not_enough_players" });
    await user.click(screen.getByTestId("results-play-again"));
    expect(await screen.findByTestId("toast")).toHaveTextContent(t("results.teammateAway"));
    expect(mocks.resync).not.toHaveBeenCalled();
    expect(screen.getByTestId("results-back-to-lobby")).toBeEnabled();
  });

  it("keeps the 'Best combo' header and says what it is in a title, in both languages", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    const header = screen.getByText("Best combo");
    expect(header).toHaveAttribute("title", "Highest multiplier a served dish earned");
    expect(header).toHaveAccessibleDescription("Highest multiplier a served dish earned");
    expect(header.nextElementSibling).toHaveTextContent("×3");
    act(() => useLanguage.getState().setLang("vi"));
    const viHeader = screen.getByText("Combo cao nhất");
    expect(viHeader).toHaveAttribute("title", "Hệ số cao nhất mà một món đã phục vụ nhận được");
    expect(viHeader).toHaveAccessibleDescription("Hệ số cao nhất mà một món đã phục vụ nhận được");
    act(() => useLanguage.getState().setLang("en"));
  });

  it("heads the team table's Cooked column with the Vietnamese 'Đã nấu'", () => {
    useLanguage.getState().setLang("vi");
    setRoom(ME);
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toContain("Đã nấu");
    useLanguage.getState().setLang("en");
  });

  it("holds the host's buttons while the connection is gone", async () => {
    setRoom(ME);
    const { room } = useRoom.getState();
    useRoom.getState().setRoom({ ...(room as RoomState), openStages: ["pho-stall"] });
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    const buttons = ["results-back-to-lobby", "results-play-again", "results-next-stage"].map(
      (id) => screen.getByTestId(id),
    );
    for (const button of buttons) expect(button).not.toHaveAttribute("aria-disabled");
    act(() => useRoom.getState().setStatus("reconnecting"));
    for (const button of buttons) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(button);
    }
    expect(mocks.restart).not.toHaveBeenCalled();
    expect(mocks.backToLobby).not.toHaveBeenCalled();
    act(() => useRoom.getState().setStatus("connected"));
    for (const button of buttons) expect(button).not.toHaveAttribute("aria-disabled");
  });

  it("shows a waiting line and Leave room to a guest", async () => {
    setRoom(OTHER);
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    expect(screen.queryByTestId("results-play-again")).toBeNull();
    expect(screen.queryByTestId("results-back-to-lobby")).toBeNull();
    expect(screen.getByTestId("results-waiting-host").textContent).toBe(
      t("results.waitingForHost"),
    );
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByTestId("results-leave"));
    expect(mocks.leave).toHaveBeenCalledTimes(1);
  });

  it("renders a player whose account is gone from the room", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-player-0").textContent).toContain("Chef0");
    // Left during the match: no longer in the room, still under their own name and chef.
    const gone = screen.getByTestId("results-player-2");
    expect(gone).toHaveTextContent("Gỗ Mun");
    expect(gone).not.toHaveTextContent(t("chef.basil"));
    expect(gone.querySelector("[data-chef]")).toHaveAttribute("data-chef", "basil");
  });

  it("shows the personal-best badge and the saved line", () => {
    setRoom(ME);
    useMatchHud.getState().set({
      result: result(3),
      saved: { matchId: MATCH, personalBests: { [ME]: true }, openedStages: [] },
    });
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-personal-best")).toBeTruthy();
    expect(screen.getByTestId("results-saving").dataset.status).toBe("saved");
  });

  it("goes from saving to delayed after 10 s and to saved when match:saved arrives", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    expect(screen.queryByTestId("results-personal-best")).toBeNull();
    expect(screen.getByTestId("results-saving").dataset.status).toBe("saving");
    act(() => void vi.advanceTimersByTime(10_500));
    expect(screen.getByTestId("results-saving").dataset.status).toBe("delayed");
    act(() =>
      useMatchHud
        .getState()
        .set({ saved: { matchId: MATCH, personalBests: {}, openedStages: [] } }),
    );
    expect(screen.getByTestId("results-saving").dataset.status).toBe("saved");
  });

  it("counts the score up, past the points of each star as it lands, to the final value", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    const shown = () => Number(screen.getByTestId("results-score-anim").textContent);
    expect(shown()).toBe(0);
    act(() => void vi.advanceTimersByTime(850));
    expect(shown()).toBeLessThan(100);
    act(() => void vi.advanceTimersByTime(100));
    expect(shown()).toBeGreaterThanOrEqual(100);
    act(() => void vi.advanceTimersByTime(450));
    expect(shown()).toBe(200);
  });

  describe("the team over the card", () => {
    const four = (stars: 0 | 1 | 2 | 3, me: 0 | 1 | 2 | 3): MatchResult => {
      const base = result(stars);
      const [first] = base.players;
      return {
        ...base,
        playerCount: 4,
        players: (["tomato", "basil", "mango", "peach"] as const).map((chefId, slot) => ({
          ...(first as MatchResult["players"][number]),
          slot,
          chefId,
          userId: slot === me ? ME : `${slot}4444444-4444-4444-8444-444444444444`,
        })),
      };
    };
    const chefs = () =>
      [...screen.getByTestId("results-chefs").querySelectorAll<HTMLElement>("[data-chef]")].map(
        (el) => [el.dataset.chef, el.style.getPropertyValue("--kc-portrait-size")],
      );
    const show = (r: MatchResult) => {
      setRoom(ME);
      useMatchHud.getState().set({ result: r });
      return render(<ResultsScreen />);
    };

    it("shows everyone who cooked, me larger and in the middle", () => {
      show(four(1, 3));
      expect(chefs()).toEqual([
        ["tomato", "72"],
        ["peach", "84"],
        ["basil", "72"],
        ["mango", "72"],
      ]);
    });

    it("hops and throws paper for a stage won, for 1.6 s from the first star, whatever is pressed", () => {
      show(result(1));
      expect(screen.getByTestId("results-chefs").className).toMatch(/hopping/);
      expect(screen.getByTestId("results-paper").children).toHaveLength(24);
      fireEvent.keyDown(window, { key: "w" });
      act(() => void vi.advanceTimersByTime(2400));
      expect(screen.getByTestId("results-paper")).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(200));
      expect(screen.queryByTestId("results-paper")).toBeNull();
      expect(screen.getByTestId("results-chefs").className).not.toMatch(/hopping/);
    });

    it("stands still, in grey, with no star", () => {
      show(result(0));
      const team = screen.getByTestId("results-chefs");
      expect(team).toHaveAttribute("data-won", "false");
      expect(team.className).not.toMatch(/hopping/);
      expect(screen.queryByTestId("results-paper")).toBeNull();
      const css = readFileSync(join(import.meta.dirname, "Celebration.module.css"), "utf8");
      expect(css).toMatch(/data-won="false"\] \.portrait\s*\{[^}]*grayscale/);
    });

    it("neither hops nor throws paper under reduced motion", () => {
      const spy = vi
        .spyOn(window, "matchMedia")
        .mockReturnValue({ matches: true } as unknown as MediaQueryList);
      show(result(3));
      expect(screen.getByTestId("results-chefs")).toHaveAttribute("data-won", "true");
      expect(screen.getByTestId("results-chefs").className).not.toMatch(/hopping/);
      expect(screen.queryByTestId("results-paper")).toBeNull();
      spy.mockRestore();
    });
  });

  it("goes on beat by beat while a key is still held from the match", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    const card = screen.getByTestId("results");
    fireEvent.keyDown(window, { key: "w", repeat: true });
    expect(card.className).toMatch(/beats/);
    fireEvent.keyDown(window, { key: "w" });
    expect(card.className).not.toMatch(/beats/);
  });

  it("shows everything at once on the first key or press, which still does its own work", async () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    const card = screen.getByTestId("results");
    expect(card.className).toMatch(/beats/);
    expect(screen.getByTestId("results-score-anim").textContent).toBe("0");
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByTestId("results-play-again"));
    expect(card.className).not.toMatch(/beats/);
    expect(screen.getByTestId("results-score-anim").textContent).toBe("200");
    expect(mocks.restart).toHaveBeenCalledTimes(1);
  });

  it("shows loading, then the missed fallback after 5 s with the footer", () => {
    setRoom(ME);
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-loading").textContent).toBe(t("results.loading"));
    expect(screen.queryByTestId("results-missed")).toBeNull();
    act(() => void vi.advanceTimersByTime(5100));
    expect(screen.getByTestId("results-missed").textContent).toBe(t("results.missed"));
    expect(screen.getByTestId("results-play-again")).toBeTruthy();
  });

  it("shows the normal screen when the result arrives at 2 s, never the missed text", () => {
    setRoom(ME);
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(2000));
    act(() => useMatchHud.getState().set({ result: result(2) }));
    act(() => void vi.advanceTimersByTime(6000));
    expect(screen.queryByTestId("results-missed")).toBeNull();
    expect(screen.queryByTestId("results-loading")).toBeNull();
    expect(screen.getByTestId("results-stars")).toBeTruthy();
  });

  it("plays the fanfare once, as the first star lands, and not on re-render", () => {
    setRoom(ME, F1);
    useMatchHud.getState().set({ result: result(3, F1) });
    const { rerender } = render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(800));
    expect(mocks.playSound).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(150));
    expect(mocks.playSound).toHaveBeenCalledTimes(1);
    expect(mocks.playSound).toHaveBeenCalledWith("fanfare3");
    rerender(<ResultsScreen />);
    act(() =>
      useMatchHud
        .getState()
        .set({ saved: { matchId: MATCH, personalBests: {}, openedStages: [] } }),
    );
    act(() => void vi.advanceTimersByTime(2000));
    expect(mocks.playSound).toHaveBeenCalledTimes(1);
  });

  it("plays the fanfare at once with reduced motion, where the stars are there at once", () => {
    const spy = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches: true } as unknown as MediaQueryList);
    const match = "f4f4f4f4-f4f4-4f4f-8f4f-f4f4f4f4f4f4";
    setRoom(ME, match);
    useMatchHud.getState().set({ result: result(2, match) });
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(1));
    expect(mocks.playSound).toHaveBeenCalledWith("fanfare2");
    spy.mockRestore();
  });

  it("plays the fanfare at once when a press shows the stars early", () => {
    const match = "f5f5f5f5-f5f5-4f5f-8f5f-f5f5f5f5f5f5";
    setRoom(ME, match);
    useMatchHud.getState().set({ result: result(1, match) });
    render(<ResultsScreen />);
    fireEvent.keyDown(window, { key: "Shift" });
    act(() => void vi.advanceTimersByTime(1));
    expect(mocks.playSound).toHaveBeenCalledWith("fanfare1");
    act(() => void vi.advanceTimersByTime(2000));
    expect(mocks.playSound).toHaveBeenCalledTimes(1);
  });

  it("plays no fanfare for a failed stage", () => {
    const match = "f6f6f6f6-f6f6-4f6f-8f6f-f6f6f6f6f6f6";
    setRoom(ME, match);
    useMatchHud.getState().set({ result: result(0, match) });
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(5000));
    expect(mocks.playSound).not.toHaveBeenCalled();
  });

  it("drops the fanfare when the results are left before it starts", () => {
    const match = "f7f7f7f7-f7f7-4f7f-8f7f-f7f7f7f7f7f7";
    setRoom(ME, match);
    useMatchHud.getState().set({ result: result(3, match) });
    const view = render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(500));
    view.unmount();
    act(() => void vi.advanceTimersByTime(5000));
    expect(mocks.playSound).not.toHaveBeenCalled();
  });

  it("stays silent when the screen re-mounts with the same result, and plays for a new match", () => {
    setRoom(ME, F2);
    useMatchHud.getState().set({ result: result(2, F2) });
    const first = render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(950));
    first.unmount();
    render(<ResultsScreen />).unmount();
    const again = render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(mocks.playSound).toHaveBeenCalledTimes(1);
    again.unmount();
    const next = "f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3";
    act(() => setRoom(ME, next));
    act(() => useMatchHud.getState().set({ result: result(2, next) }));
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(950));
    expect(mocks.playSound).toHaveBeenCalledTimes(2);
  });

  it("plays nothing for 0 stars", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(0) });
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(mocks.playSound).not.toHaveBeenCalled();
    expect(screen.getByText(t("results.notYet", { score: 100 }))).toBeTruthy();
  });

  it("toasts an ack error from Play again", async () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    mocks.restart.mockResolvedValue({ ok: false, code: "offline" });
    render(
      <>
        <ResultsScreen />
        <ToastHost />
      </>,
    );
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByTestId("results-play-again"));
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("error.offline")),
    ).toBeTruthy();
  });

  it("ignores personal bests from a saved line of another match", () => {
    setRoom(ME);
    useMatchHud.getState().set({
      result: result(2),
      saved: { matchId: OTHER_MATCH, personalBests: { [ME]: true }, openedStages: [] },
    });
    render(<ResultsScreen />);
    expect(screen.queryByTestId("results-personal-best")).toBeNull();
    expect(screen.getByTestId("results-saving").dataset.status).toBe("saving");
  });

  it("treats a result from a previous match as absent and falls back to missed", () => {
    setRoom(ME, OTHER_MATCH);
    useMatchHud.getState().set({
      result: result(3),
      saved: { matchId: MATCH, personalBests: { [ME]: true }, openedStages: [] },
    });
    render(<ResultsScreen />);
    expect(screen.queryByTestId("results-stars")).toBeNull();
    expect(screen.getByTestId("results-loading")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(5100));
    expect(screen.getByTestId("results-missed")).toBeTruthy();
    expect(screen.queryByTestId("results-personal-best")).toBeNull();
  });

  it("shows the missed fallback when the room has no result at all", () => {
    setRoom(ME, null);
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(5100));
    expect(screen.getByTestId("results-missed")).toBeTruthy();
  });

  it("shows all three stars without the reveal animation at 0 stars", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(0) });
    render(<ResultsScreen />);
    const stars = screen.getByTestId("results-stars");
    const svgs = stars.querySelectorAll("svg");
    expect(svgs.length).toBe(3);
    svgs.forEach((svg) => {
      expect(svg.getAttribute("data-filled")).toBe("false");
      expect(svg.getAttribute("class")).not.toMatch(/reveal/);
    });
    expect(stars.textContent).toContain("300");
  });

  it("shows the final score at once with reduced motion", () => {
    const spy = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches: true } as unknown as MediaQueryList);
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-score-anim").textContent).toBe("200");
    spy.mockRestore();
  });

  it("shows the buttons when the host changes to me", () => {
    setRoom(OTHER);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    expect(screen.queryByTestId("results-play-again")).toBeNull();
    act(() => setRoom(ME));
    expect(screen.getByTestId("results-play-again")).toBeTruthy();
    expect(screen.queryByTestId("results-waiting-host")).toBeNull();
  });

  it("toasts ack errors from Back to lobby and Leave room", async () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    mocks.backToLobby.mockResolvedValue({ ok: false, code: "offline" });
    const view = render(
      <>
        <ResultsScreen />
        <ToastHost />
      </>,
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByTestId("results-back-to-lobby"));
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("error.offline")),
    ).toBeTruthy();
    view.unmount();
    useToasts.setState({ items: [] });
    act(() => setRoom(OTHER));
    mocks.leave.mockResolvedValue({ ok: false, code: "timeout" });
    render(
      <>
        <ResultsScreen />
        <ToastHost />
      </>,
    );
    await user.click(screen.getByTestId("results-leave"));
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("error.timeout")),
    ).toBeTruthy();
  });

  it("resyncs once on wrong_phase and clears the room on not_in_room", async () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    mocks.restart.mockResolvedValue({ ok: false, code: "wrong_phase" });
    mocks.resync.mockResolvedValue({ ok: false, code: "timeout" });
    render(<ResultsScreen />);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByTestId("results-play-again"));
    await vi.waitFor(() => expect(mocks.resync).toHaveBeenCalledTimes(1));
    expect(useRoom.getState().room).not.toBeNull();
    mocks.restart.mockResolvedValue({ ok: false, code: "not_in_room" });
    mocks.resync.mockResolvedValue({ ok: false, code: "not_in_room" });
    await user.click(screen.getByTestId("results-play-again"));
    await vi.waitFor(() => expect(useRoom.getState().room).toBeNull());
  });

  it("shows each player's stat values", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    const cells = Array.from(screen.getByTestId("results-player-0").querySelectorAll("td")).map(
      (c) => c.textContent,
    );
    expect(cells).toEqual(["3", "4", "2", "1"]);
  });

  it("heads the team table with Served, Chopped, Cooked and Washed, so a chef who only cooked still shows work", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    const heads = Array.from(
      screen.getByTestId("results-players").querySelectorAll("thead th"),
    ).map((h) => h.textContent);
    expect(heads).toEqual([t("results.team"), "Served", "Chopped", "Cooked", "Washed"]);
  });

  it("keeps the actions in a sticky bar and lets the team table scroll inside its card", () => {
    const css = readFileSync(join(import.meta.dirname, "ResultsScreen.module.css"), "utf8");
    const rule = (name: string) => new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    expect(rule("actions")).toMatch(/position:\s*sticky/);
    expect(rule("actions")).toMatch(/bottom:\s*0/);
    expect(rule("playersScroll")).toMatch(/max-height:/);
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    const region = screen.getByRole("region", { name: t("results.team") });
    expect(region.className).toContain("playersScroll");
    expect(region).toHaveAttribute("tabindex", "0");
    expect(rule("playersScroll")).toMatch(/overflow-y:\s*auto/);
    expect(screen.getByTestId("results-play-again")).toBeInTheDocument();
  });

  it("lets the action bar sit after the content in a window 480 px tall or less, so it never covers the stars", () => {
    const css = readFileSync(join(import.meta.dirname, "ResultsScreen.module.css"), "utf8");
    const start = css.indexOf("@media (max-height: 480px) {");
    expect(start).toBeGreaterThan(0);
    const block = css.slice(start, css.indexOf("\n}\n", start));
    expect(block).toMatch(/\.actions\s*\{[^}]*position:\s*static/);
    // the floating bar stays for every taller window
    expect(css.slice(0, start)).toMatch(/\.actions\s*\{[^}]*position:\s*sticky/);
  });

  it("keeps the stat columns whole and cuts a name on one line, with the full name in title", () => {
    const css = readFileSync(join(import.meta.dirname, "ResultsScreen.module.css"), "utf8");
    expect(css).toMatch(
      /\.players th:not\(:first-child\),\s*\.players td\s*\{[^}]*white-space:\s*nowrap/,
    );
    expect(css).toMatch(/\.name\s*\{[^}]*text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.name\s*\{[^}]*white-space:\s*nowrap/);
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    expect(screen.getByText("Chef0")).toHaveAttribute("title", "Chef0");
  });
});

describe("stages on the results screen", () => {
  const FIRST = "first-grill";
  const SECOND = "frying-corner";
  const click = (id: string) =>
    userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByTestId(id));
  const room = (over: Partial<RoomState> = {}) =>
    act(() => {
      setRoom(ME);
      const r = useRoom.getState().room as RoomState;
      useRoom.getState().setRoom({ ...r, levelId: FIRST, openStages: [FIRST], ...over });
    });
  const finish = (stars: 0 | 1 | 2 | 3, over: Partial<MatchResult> = {}) =>
    act(() =>
      useMatchHud.getState().set({ result: { ...result(stars), levelId: FIRST, ...over } }),
    );
  const save = (openedStages: string[] = []) =>
    act(() =>
      useMatchHud.getState().set({ saved: { matchId: MATCH, personalBests: {}, openedStages } }),
    );

  it("a loss says what 1 star needs, and offers no next stage", () => {
    room();
    finish(0);
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-stage")).toHaveTextContent("1-1 First Grill");
    expect(screen.getByTestId("results-headline")).toHaveTextContent(
      "Not yet: 1 star needs 100 points",
    );
    save();
    expect(screen.queryByTestId("results-next-stage")).toBeNull();
    expect(screen.getByTestId("results-opened")).toBeEmptyDOMElement();
  });

  it("Next stage waits for the save, then goes to the lobby with that stage chosen", async () => {
    room();
    finish(1);
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-next-stage")).toHaveAttribute("aria-disabled", "true");
    await click("results-next-stage");
    expect(mocks.backToLobby).not.toHaveBeenCalled();

    room({ openStages: [FIRST, SECOND] });
    save([SECOND]);
    expect(screen.getByTestId("results-opened")).toHaveTextContent(
      "New stage open: 1-2 Frying Corner",
    );
    await click("results-next-stage");
    expect(mocks.backToLobby).toHaveBeenCalledTimes(1);
    expect(mocks.setLevel).toHaveBeenCalledExactlyOnceWith(SECOND);
  });

  it("does not choose a stage when the room could not go back to the lobby", async () => {
    mocks.backToLobby.mockResolvedValue({ ok: false, code: "not_host" });
    room({ openStages: [FIRST, SECOND] });
    finish(1);
    render(<ResultsScreen />);
    await click("results-next-stage");
    expect(mocks.setLevel).not.toHaveBeenCalled();
    expect(useToasts.getState().items).toHaveLength(1);
  });

  it("an unsaved win says that nothing opens, and Next stage stays off", () => {
    room();
    finish(2);
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(10_500));
    expect(screen.getByTestId("results-saving")).toHaveTextContent(t("results.savingSlowWon"));
    expect(screen.getByTestId("results-next-stage")).toHaveAttribute("aria-disabled", "true");
  });

  it("offers no next stage that the server would refuse this host", () => {
    room({ levelId: FIRST, openStages: [FIRST] });
    finish(1, { levelId: SECOND });
    save();
    render(<ResultsScreen />);
    expect(screen.queryByTestId("results-next-stage")).toBeNull();
    expect(screen.getByTestId("results-play-again")).toHaveTextContent("Play stage 1-1");
  });

  it("a guest sees what opened for them and that the host decides", () => {
    room({ hostUserId: OTHER, openStages: [FIRST, SECOND, "starter-kitchen"] });
    finish(1);
    save([SECOND, "starter-kitchen"]);
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-opened")).toHaveTextContent(
      "New stages open: 1-2 Frying Corner, 1-3 Full Kitchen",
    );
    expect(screen.queryByTestId("results-next-stage")).toBeNull();
    expect(screen.getByTestId("results-waiting-host")).toHaveTextContent(
      t("results.waitingForHost"),
    );
  });

  it("closes the campaign after its last stage, and only there", () => {
    const last = listStages().at(-1) as string;
    room({ levelId: last, openStages: listStages() });
    finish(1, { levelId: last });
    save();
    const { unmount } = render(<ResultsScreen />);
    expect(screen.getByTestId("results-last-stage")).toBeInTheDocument();
    expect(screen.queryByTestId("results-next-stage")).toBeNull();
    unmount();
    room({ levelId: "test-kitchen" });
    finish(1, { levelId: "test-kitchen" });
    render(<ResultsScreen />);
    expect(screen.queryByTestId("results-last-stage")).toBeNull();
    expect(screen.queryByTestId("results-next-stage")).toBeNull();
  });

  it("speaks to one chef, not to a team, when the match was played alone", () => {
    room();
    finish(2, { playerCount: 1 });
    render(<ResultsScreen />);
    expect(screen.getByText("Great cooking!")).toBeInTheDocument();
    expect(screen.getByText("Your score")).toBeInTheDocument();
    expect(screen.queryByText(/team/i)).toBeNull();
    // no team table for one chef
    expect(screen.queryByTestId("results-players")).toBeNull();
  });
});
