import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  resync: vi.fn(),
  playSound: vi.fn(),
}));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));
vi.mock("../../game/audioBridge", () => ({ playSound: mocks.playSound }));

const t = createT("en");
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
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

function setRoom(hostUserId: string) {
  const r: RoomState = {
    code: "ABC234",
    phase: "results",
    hostUserId,
    levelId: "starter-kitchen",
    players: [player(0, ME), player(1, OTHER)],
    matchId: MATCH,
  };
  useRoom.getState().setRoom(r);
}

function result(stars: 0 | 1 | 2 | 3): MatchResult {
  const stats = {
    ordersDelivered: 3,
    itemsChopped: 4,
    itemsCooked: 2,
    dishesWashed: 1,
    itemsThrown: 0,
  };
  return {
    matchId: MATCH,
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
      { userId: ME, slot: 0, chefId: "tomato", stats },
      { userId: GONE, slot: 2, chefId: "basil", stats },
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
  useMatchHud.getState().reset();
  useToasts.setState({ items: [] });
  setUser();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ResultsScreen", () => {
  it("shows a 2-star result to the host and restarts on Play again", async () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(2) });
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-stars").dataset.stars).toBe("2");
    expect(screen.getByTestId("results-score").textContent).toBe("200");
    expect(screen.getByRole("heading", { name: t("results.headline.2") })).toBeTruthy();
    const again = screen.getByTestId("results-play-again");
    expect((again as HTMLButtonElement).disabled).toBe(false);
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(again);
    expect(mocks.restart).toHaveBeenCalledTimes(1);
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByTestId("results-back-to-lobby"));
    expect(mocks.backToLobby).toHaveBeenCalledTimes(1);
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
    expect(screen.getByTestId("results-player-2").textContent).toContain(t("chef.basil"));
  });

  it("shows the personal-best badge and the saved line", () => {
    setRoom(ME);
    useMatchHud.getState().set({
      result: result(3),
      saved: { matchId: MATCH, personalBests: { [ME]: true } },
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
    act(() => useMatchHud.getState().set({ saved: { matchId: MATCH, personalBests: {} } }));
    expect(screen.getByTestId("results-saving").dataset.status).toBe("saved");
  });

  it("counts the score up to the final value", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(1) });
    render(<ResultsScreen />);
    expect(screen.getByTestId("results-score-anim").textContent).toBe("0");
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByTestId("results-score-anim").textContent).toBe("200");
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

  it("plays the fanfare once, about 300 ms after showing, and not on re-render", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(3) });
    const { rerender } = render(<ResultsScreen />);
    expect(mocks.playSound).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(350));
    expect(mocks.playSound).toHaveBeenCalledTimes(1);
    expect(mocks.playSound).toHaveBeenCalledWith("fanfare3");
    rerender(<ResultsScreen />);
    act(() => useMatchHud.getState().set({ saved: { matchId: MATCH, personalBests: {} } }));
    act(() => void vi.advanceTimersByTime(2000));
    expect(mocks.playSound).toHaveBeenCalledTimes(1);
  });

  it("plays nothing for 0 stars", () => {
    setRoom(ME);
    useMatchHud.getState().set({ result: result(0) });
    render(<ResultsScreen />);
    act(() => void vi.advanceTimersByTime(1000));
    expect(mocks.playSound).not.toHaveBeenCalled();
    expect(screen.getByText(t("results.noStars"))).toBeTruthy();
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
    expect(await screen.findByText(t("error.offline"))).toBeTruthy();
  });
});
