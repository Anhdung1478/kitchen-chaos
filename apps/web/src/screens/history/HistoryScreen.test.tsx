import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { api, type ApiResult } from "../../net/api";
import type { MatchHistoryEntry, MatchHistoryResponse } from "../../net/protocol";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Lan",
  chefId: "tomato",
};

function entry(n: number, over: Partial<MatchHistoryEntry> = {}): MatchHistoryEntry {
  return {
    matchId: `m-${n}`,
    levelId: "starter-kitchen",
    playerCount: 2,
    startedAt: "2026-12-01T10:00:00.000Z",
    endedAt: "2026-12-01T10:05:00.000Z",
    finalScore: 100 + n,
    stars: 2,
    ordersCompleted: 3,
    ordersFailed: 1,
    tipsTotal: 0,
    bestCombo: 1,
    slot: 0,
    chefId: "tomato",
    personalBest: false,
    stats: {} as MatchHistoryEntry["stats"],
    players: [
      { userId: USER.id, displayName: "Lan", slot: 0, chefId: "tomato" },
      {
        userId: "22222222-2222-4222-8222-222222222222",
        displayName: "Bo",
        slot: 1,
        chefId: "mango",
      },
    ],
    ...over,
  };
}
const ok = (matches: MatchHistoryEntry[], nextCursor: string | null = null) =>
  ({ ok: true, data: { matches, nextCursor } }) as ApiResult<MatchHistoryResponse>;

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={["/history"]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useSession.setState({ status: "authenticated", user: USER, notice: null });
});
afterEach(() => vi.restoreAllMocks());

describe("HistoryScreen", () => {
  it("marks the loading text as not ready, and what comes after it as ready", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(ok([]));
    renderScreen();
    expect(screen.getByTestId("history-loading")).toHaveAttribute("data-waiting");
    expect(screen.getByTestId("history-loading")).toHaveClass("kc-late");
    expect(await screen.findByTestId("history-empty")).not.toHaveAttribute("data-waiting");
  });

  it("an empty history shows the cheerful line", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(ok([]));
    renderScreen();
    expect(await screen.findByTestId("history-empty")).toHaveTextContent("No matches yet");
    expect(screen.queryByTestId("history-load-more")).toBeNull();
  });

  it("an empty page with a cursor is not 'no matches': Load more stays reachable", async () => {
    const listMatches = vi
      .spyOn(api, "listMatches")
      .mockResolvedValueOnce(ok([], "c1"))
      .mockResolvedValueOnce(ok([entry(1)], null));
    renderScreen();
    await userEvent.click(await screen.findByTestId("history-load-more"));
    expect(await screen.findByTestId("history-row-m-1")).toBeInTheDocument();
    expect(screen.queryByTestId("history-empty")).toBeNull();
    expect(listMatches).toHaveBeenLastCalledWith({ limit: 20, cursor: "c1" });
  });

  it("shows a row per match with its score, stars and level", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(
      ok([entry(1), entry(2, { levelId: "night-market", stars: 3 })]),
    );
    renderScreen();
    const row = await screen.findByTestId("history-row-m-1");
    expect(row).toHaveAttribute("data-score", "101");
    expect(row).toHaveAttribute("data-stars", "2");
    expect(row).toHaveAttribute("data-level", "starter-kitchen");
    expect(row).toHaveTextContent("Full Kitchen");
    expect(row).toHaveTextContent("3 / 1");
    expect(row).toHaveTextContent("1 Dec 2026");
    expect(within(row).getAllByRole("img", { name: /portrait/ }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId("history-row-m-2")).toHaveTextContent("Market Night");
  });

  it("shows the stage's number, and copes with the test kitchen and a level that is gone", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(
      ok([entry(1), entry(2, { levelId: "test-kitchen" }), entry(3, { levelId: "gone-kitchen" })]),
    );
    renderScreen();
    expect(await screen.findByTestId("history-row-m-1")).toHaveTextContent("1-3 Full Kitchen");
    expect(screen.getByTestId("history-row-m-2")).toHaveTextContent("Test Kitchen");
    expect(screen.getByTestId("history-row-m-3")).toHaveTextContent("gone-kitchen");
  });

  it("marks the personal best", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(
      ok([entry(1), entry(2, { personalBest: true })]),
    );
    renderScreen();
    await screen.findByTestId("history-row-m-1");
    expect(within(screen.getByTestId("history-row-m-2")).getByText("New best")).toBeInTheDocument();
    const badge = within(screen.getByTestId("history-row-m-2")).getByText("New best");
    expect(badge.closest("[title]")).toHaveAttribute(
      "title",
      "Set a new personal best when played",
    );
    expect(screen.getByTestId("history-row-m-2")).toHaveTextContent(
      "Set a new personal best when played",
    );
    expect(screen.getByTestId("history-row-m-2")).toHaveAttribute("data-personal-best", "true");
    expect(screen.getByTestId("history-row-m-1")).toHaveAttribute("data-personal-best", "false");
    expect(within(screen.getByTestId("history-row-m-1")).queryByText("New best")).toBeNull();
  });

  it("shows the players that are there when fewer than playerCount remain", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(
      ok([
        entry(1, {
          playerCount: 4,
          players: [entry(1).players[0] as MatchHistoryEntry["players"][number]],
        }),
      ]),
    );
    renderScreen();
    const row = await screen.findByTestId("history-row-m-1");
    expect(within(row).getAllByRole("img", { name: /portrait/ })).toHaveLength(1);
  });

  it("Load more asks for the next page by its cursor and is gone at the end", async () => {
    const listMatches = vi
      .spyOn(api, "listMatches")
      .mockResolvedValueOnce(ok([entry(1)], "c1"))
      .mockResolvedValueOnce(ok([entry(2)], null));
    renderScreen();
    await screen.findByTestId("history-row-m-1");
    await userEvent.click(screen.getByTestId("history-load-more"));
    expect(await screen.findByTestId("history-row-m-2")).toBeInTheDocument();
    expect(listMatches).toHaveBeenLastCalledWith({ limit: 20, cursor: "c1" });
    expect(screen.queryByTestId("history-load-more")).toBeNull();
  });

  it("after Load more the focus is on the first new match, with or without a further page", async () => {
    vi.spyOn(api, "listMatches")
      .mockResolvedValueOnce(ok([entry(1)], "c1"))
      .mockResolvedValueOnce(ok([entry(2), entry(3)], "c2"))
      .mockResolvedValueOnce(ok([entry(4), entry(5)], null));
    renderScreen();
    await userEvent.click(await screen.findByTestId("history-load-more"));
    expect(await screen.findByTestId("history-row-m-2")).toHaveFocus();
    await userEvent.click(screen.getByTestId("history-load-more"));
    expect(await screen.findByTestId("history-row-m-4")).toHaveFocus();
    expect(screen.queryByTestId("history-load-more")).toBeNull();
  });

  it("keeps the focus on the button when a page brings nothing new", async () => {
    vi.spyOn(api, "listMatches")
      .mockResolvedValueOnce(ok([entry(1)], "c1"))
      .mockResolvedValueOnce(ok([entry(1)], "c2"));
    renderScreen();
    await userEvent.click(await screen.findByTestId("history-load-more"));
    await waitFor(() =>
      expect(screen.getByTestId("history-load-more")).not.toHaveAttribute("aria-busy"),
    );
    expect(screen.getByTestId("history-load-more")).toHaveFocus();
  });

  it("a page that fails keeps the focus on Try again, and its retry never drops it", async () => {
    let answer: (r: ApiResult<MatchHistoryResponse>) => void = () => undefined;
    const failed = { ok: false, status: 500, code: "internal", fields: {} } as const;
    vi.spyOn(api, "listMatches")
      .mockResolvedValueOnce(ok([entry(1)], "c1"))
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(failed)
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    renderScreen();
    await userEvent.click(await screen.findByTestId("history-load-more"));
    expect(await screen.findByTestId("history-retry")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByTestId("history-retry")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByTestId("history-load-more")).toHaveFocus();
    await act(async () => answer(ok([entry(2)], null)));
    expect(screen.getByTestId("history-row-m-2")).toHaveFocus();
  });

  it("a retry of the first page keeps the focus on the message and takes it to the list", async () => {
    let answer: (r: ApiResult<MatchHistoryResponse>) => void = () => undefined;
    const failed = { ok: false, status: 500, code: "internal", fields: {} } as const;
    vi.spyOn(api, "listMatches")
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(failed)
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    renderScreen();
    await userEvent.click(await screen.findByTestId("history-retry"));
    expect(await screen.findByTestId("history-retry")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByTestId("history-loading")).toHaveFocus();
    await act(async () => answer(ok([entry(1)])));
    expect(screen.getByTestId("history-row-m-1")).toHaveFocus();
  });

  it("does not take the focus back when the player has moved on", async () => {
    let answer: (r: ApiResult<MatchHistoryResponse>) => void = () => undefined;
    vi.spyOn(api, "listMatches")
      .mockResolvedValueOnce(ok([entry(1)], "c1"))
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    renderScreen();
    await userEvent.click(await screen.findByTestId("history-load-more"));
    act(() => screen.getByTestId("history-scroll").focus());
    await act(async () => answer(ok([entry(2)], null)));
    expect(screen.getByTestId("history-row-m-2")).toBeInTheDocument();
    expect(screen.getByTestId("history-scroll")).toHaveFocus();
  });

  it("does not take focus when the player did not press Load more", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(ok([entry(1)], null));
    renderScreen();
    await screen.findByTestId("history-row-m-1");
    expect(screen.getByTestId("history-scroll")).not.toHaveFocus();
  });

  it("a failed load shows the message and Try again retries", async () => {
    const listMatches = vi
      .spyOn(api, "listMatches")
      .mockResolvedValueOnce({ ok: false, status: 500, code: "internal", fields: {} })
      .mockResolvedValueOnce(ok([entry(1)]));
    renderScreen();
    expect(await screen.findByTestId("history-error")).toHaveTextContent(
      "Couldn't load your match history.",
    );
    await userEvent.click(screen.getByTestId("history-retry"));
    await waitFor(() => expect(screen.getByTestId("history-row-m-1")).toBeInTheDocument());
    expect(listMatches).toHaveBeenCalledTimes(2);
  });

  it("the list scrolls inside its panel and can be reached by keyboard", async () => {
    vi.spyOn(api, "listMatches").mockResolvedValue(ok([entry(1)]));
    renderScreen();
    await screen.findByTestId("history-row-m-1");
    expect(screen.getByTestId("history-scroll")).toHaveAttribute("tabindex", "0");
  });

  it("is in Vietnamese when the language is", async () => {
    useLanguage.getState().setLang("vi");
    vi.spyOn(api, "listMatches").mockResolvedValue(ok([entry(1, { personalBest: true })]));
    renderScreen();
    const row = await screen.findByTestId("history-row-m-1");
    expect(row).toHaveTextContent("Kỷ lục mới");
    expect(row).toHaveTextContent("Lập kỷ lục mới khi chơi trận này");
    expect(screen.getByRole("heading", { level: 1, name: "Lịch sử trận" })).toBeInTheDocument();
  });
});
