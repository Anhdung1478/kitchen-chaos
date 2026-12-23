import { listStages } from "@kc/game-content";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import { api, type ApiResult } from "../../net/api";
import type {
  LevelProgressDto,
  MatchHistoryEntry,
  ProfileDto,
  ProfileResponse,
  UpdateProfileResponse,
} from "../../net/protocol";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";
import { useToasts } from "../../state/toasts";
import { AppRoutes } from "../../app/routes";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Lan",
  chefId: "tomato",
};

const PROFILE: ProfileDto = {
  userId: USER.id,
  username: USER.username,
  displayName: "Lan",
  chefId: "tomato",
  matchesPlayed: 4,
  ordersCompleted: 20,
  ordersFailed: 3,
  totalScore: 600,
  bestScore: 180,
  totalStars: 7,
};

const PROGRESS: LevelProgressDto = {
  levelId: "starter-kitchen",
  bestScore: 180,
  bestStars: 3,
  matchesCompleted: 4,
};

function match(n: number, over: Partial<MatchHistoryEntry> = {}): MatchHistoryEntry {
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
    players: [],
    ...over,
  };
}

const okProfile = (
  profile: ProfileDto = PROFILE,
  levelProgress: LevelProgressDto[] = [PROGRESS],
): ApiResult<ProfileResponse> => ({ ok: true, data: { profile, levelProgress, openStages: [] } });
const fail = (status: number, code: string, fields: Record<string, string> = {}) =>
  ({ ok: false, status, code, fields }) as const;

function mockApi(
  opts: {
    profile?: ApiResult<ProfileResponse>;
    matches?: MatchHistoryEntry[];
    patch?: ApiResult<UpdateProfileResponse>;
  } = {},
) {
  const getProfile = vi.spyOn(api, "getProfile").mockResolvedValue(opts.profile ?? okProfile());
  const listMatches = vi.spyOn(api, "listMatches").mockResolvedValue({
    ok: true,
    data: { matches: opts.matches ?? [], nextCursor: null },
  });
  const patchProfile = vi
    .spyOn(api, "patchProfile")
    .mockResolvedValue(opts.patch ?? { ok: true, data: { profile: PROFILE } });
  return { getProfile, listMatches, patchProfile };
}

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={["/profile"]}>
      <Routes>
        <Route path="/history" element={<p data-testid="history-page" />} />
        <Route path="*" element={<AppRoutes />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useToasts.setState({ items: [] });
  useSession.setState({ status: "authenticated", user: USER, notice: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("ProfileScreen", () => {
  it("asks for the profile and the five newest matches", async () => {
    const { getProfile, listMatches } = mockApi();
    renderScreen();
    await screen.findByTestId("profile-username");
    expect(getProfile).toHaveBeenCalledTimes(1);
    expect(listMatches).toHaveBeenCalledWith({ limit: 5 });
  });

  it("shows the username, the stat tiles and the kitchens", async () => {
    mockApi();
    renderScreen();
    expect(await screen.findByTestId("profile-username")).toHaveTextContent("@chef_one");
    expect(screen.getByTestId("profile-total-matches")).toHaveTextContent("4");
    expect(screen.getByTestId("profile-best-score")).toHaveTextContent("180");
    expect(screen.getByTestId("profile-total-stars")).toHaveTextContent("7");
  });

  it("a level with progress carries its best score, stars and matches", async () => {
    mockApi();
    renderScreen();
    const row = await screen.findByTestId("profile-level-starter-kitchen");
    expect(row).toHaveAttribute("data-best-score", "180");
    expect(row).toHaveAttribute("data-stars", "3");
    expect(row).toHaveAttribute("data-matches", "4");
    expect(row).toHaveTextContent("Best: 180");
    expect(row).toHaveTextContent("4 matches");
  });

  it("gives each stat tile a stable id and its number in data-value", async () => {
    mockApi();
    renderScreen();
    await screen.findByTestId("profile-username");
    expect(screen.getByTestId("profile-stat-matches")).toHaveAttribute("data-value", "4");
    expect(screen.getByTestId("profile-stat-best-score")).toHaveAttribute("data-value", "180");
    expect(screen.getByTestId("profile-stat-stars")).toHaveAttribute("data-value", "7");
  });

  it("lists the test kitchen in test mode only", async () => {
    mockApi();
    const first = renderScreen();
    expect(await screen.findByTestId("profile-level-test-kitchen")).toBeInTheDocument();
    first.unmount();
    vi.stubEnv("MODE", "production");
    renderScreen();
    await screen.findByTestId("profile-level-starter-kitchen");
    expect(screen.queryByTestId("profile-level-test-kitchen")).toBeNull();
  });

  it("groups the best results by chapter, with the stage reached and the stars out of the total", async () => {
    mockApi({
      profile: okProfile(PROFILE, [
        { ...PROGRESS, levelId: "first-grill", bestStars: 2 },
        PROGRESS,
        { ...PROGRESS, levelId: "test-kitchen", bestStars: 1 },
      ]),
    });
    renderScreen();
    const total = String(listStages().length * 3);
    const progress = await screen.findByTestId("profile-progress");
    expect(progress).toHaveTextContent("Stage 1-2");
    expect(progress).toHaveAttribute("data-stars", "5");
    expect(progress).toHaveAttribute("data-total", total);
    expect(screen.getByTestId("profile-total-stars")).toHaveTextContent(`7 / ${total}`);
    const chapter = screen.getByTestId("profile-chapter-starter-kitchen");
    expect(within(chapter).getByRole("heading", { level: 3 })).toHaveTextContent(
      "Chapter 1: Starter Kitchen5 of 9 stars",
    );
    expect(within(chapter).getByTestId("profile-level-first-grill")).toHaveTextContent(
      "1-1 First Grill",
    );
    expect(within(chapter).getByTestId("profile-level-frying-corner")).toHaveTextContent(
      "Not played yet",
    );
    expect(within(chapter).queryByTestId("profile-level-test-kitchen")).toBeNull();
  });

  it("ignores stored progress for a level the game no longer has", async () => {
    mockApi({
      profile: okProfile(PROFILE, [PROGRESS, { ...PROGRESS, levelId: "gone-kitchen" }]),
    });
    renderScreen();
    expect(await screen.findByTestId("profile-level-starter-kitchen")).toBeInTheDocument();
    expect(screen.queryByTestId("profile-level-gone-kitchen")).toBeNull();
  });

  describe("chef saves in flight", () => {
    type Patch = (r: ApiResult<UpdateProfileResponse>) => void;
    const withChef = (chefId: string): ApiResult<UpdateProfileResponse> => ({
      ok: true,
      data: { profile: { ...PROFILE, chefId } },
    });
    function deferred() {
      mockApi();
      const pending: { body: unknown; settle: Patch }[] = [];
      vi.spyOn(api, "patchProfile").mockImplementation(
        (body) =>
          new Promise((settle) => {
            pending.push({ body, settle });
          }),
      );
      return pending;
    }
    const selected = () =>
      ["tomato", "basil", "mango", "taro"].filter(
        (c) => screen.getByTestId(`profile-chef-${c}`).getAttribute("aria-selected") === "true",
      );

    it("A succeeds, the queued B fails: everything ends on A", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      expect(pending).toHaveLength(1);
      await act(async () => pending[0]?.settle(withChef("mango")));
      await waitFor(() => expect(pending).toHaveLength(2));
      expect(pending[1]?.body).toEqual({ chefId: "taro" });
      await act(async () => pending[1]?.settle(fail(500, "internal")));
      await waitFor(() => expect(selected()).toEqual(["mango"]));
      expect(useSession.getState().user?.chefId).toBe("mango");
    });

    it("A then B, A resolves after B was clicked: ends on B everywhere", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      await act(async () => pending[0]?.settle(withChef("mango")));
      await waitFor(() => expect(pending).toHaveLength(2));
      await act(async () => pending[1]?.settle(withChef("taro")));
      await waitFor(() => expect(useSession.getState().user?.chefId).toBe("taro"));
      expect(selected()).toEqual(["taro"]);
    });

    it("A fails then B succeeds: ends on B", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      await act(async () => pending[0]?.settle(fail(500, "internal")));
      await waitFor(() => expect(pending).toHaveLength(2));
      await act(async () => pending[1]?.settle(withChef("taro")));
      await waitFor(() => expect(selected()).toEqual(["taro"]));
      expect(useSession.getState().user?.chefId).toBe("taro");
    });

    it("A, B, C clicked while A is in flight: only A and C are sent, ends on C", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-basil"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      await act(async () => pending[0]?.settle(withChef("mango")));
      await waitFor(() => expect(pending).toHaveLength(2));
      expect(pending.map((p) => p.body)).toEqual([{ chefId: "mango" }, { chefId: "taro" }]);
      await act(async () => pending[1]?.settle(withChef("taro")));
      await waitFor(() => expect(useSession.getState().user?.chefId).toBe("taro"));
      expect(selected()).toEqual(["taro"]);
      expect(pending).toHaveLength(2);
    });

    it("A, B, then A again while A is in flight: one request, not stuck", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-basil"));
      await userEvent.click(screen.getByTestId("profile-chef-mango"));
      await act(async () => pending[0]?.settle(withChef("mango")));
      await waitFor(() => expect(selected()).toEqual(["mango"]));
      expect(pending).toHaveLength(1);
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      expect(pending).toHaveLength(2);
    });

    it("leaving with one save in flight and one queued still sends the queued one", async () => {
      const pending = deferred();
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const view = renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      view.unmount();
      await act(async () => pending[0]?.settle(withChef("mango")));
      await waitFor(() => expect(pending).toHaveLength(2));
      await act(async () => pending[1]?.settle(withChef("taro")));
      await waitFor(() => expect(useSession.getState().user?.chefId).toBe("taro"));
      expect(useToasts.getState().items).toEqual([]);
      expect(errors).not.toHaveBeenCalled();
    });

    it("a rejecting save goes back to the confirmed chef and is not stuck", async () => {
      mockApi();
      const patch = vi.spyOn(api, "patchProfile").mockRejectedValueOnce(new Error("boom"));
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await waitFor(() => expect(selected()).toEqual(["tomato"]));
      expect(useToasts.getState().items[0]?.variant).toBe("error");
      patch.mockResolvedValueOnce(withChef("taro"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      await waitFor(() => expect(useSession.getState().user?.chefId).toBe("taro"));
    });

    it("a burst of quick changes shows one 'Profile updated!' toast, after the last save", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-basil"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      await act(async () => pending[0]?.settle(withChef("mango")));
      expect(useToasts.getState().items).toEqual([]);
      await waitFor(() => expect(pending).toHaveLength(2));
      await act(async () => pending[1]?.settle(withChef("taro")));
      await waitFor(() => expect(useToasts.getState().items).toHaveLength(1));
      expect(useToasts.getState().items[0]).toMatchObject({
        variant: "success",
        text: "Profile updated!",
      });
    });

    it("two changes one after the other leave one toast on screen", async () => {
      mockApi();
      vi.spyOn(api, "patchProfile")
        .mockResolvedValueOnce(withChef("mango"))
        .mockResolvedValueOnce(withChef("taro"));
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await waitFor(() => expect(useToasts.getState().items).toHaveLength(1));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      await waitFor(() => expect(useSession.getState().user?.chefId).toBe("taro"));
      await waitFor(() => expect(useToasts.getState().items).toHaveLength(1));
    });

    it("a failed save of a burst shows its error and no success toast", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await userEvent.click(screen.getByTestId("profile-chef-taro"));
      await act(async () => pending[0]?.settle(withChef("mango")));
      await waitFor(() => expect(pending).toHaveLength(2));
      await act(async () => pending[1]?.settle(fail(500, "internal")));
      await waitFor(() => expect(selected()).toEqual(["mango"]));
      expect(useToasts.getState().items.map((i) => i.variant)).toEqual(["error"]);
    });

    it("A fails and nothing else was clicked: back to the confirmed chef", async () => {
      const pending = deferred();
      renderScreen();
      await userEvent.click(await screen.findByTestId("profile-chef-mango"));
      await act(async () => pending[0]?.settle(fail(500, "internal")));
      await waitFor(() => expect(selected()).toEqual(["tomato"]));
      expect(useSession.getState().user?.chefId).toBe("tomato");
    });
  });

  it("a name save that finishes after leaving patches the session and logs nothing", async () => {
    mockApi();
    let settle: (r: ApiResult<UpdateProfileResponse>) => void = () => undefined;
    vi.spyOn(api, "patchProfile").mockImplementation(() => new Promise((r) => (settle = r)));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = renderScreen();
    await userEvent.type(await screen.findByTestId("profile-display-name"), "x");
    await userEvent.click(screen.getByTestId("profile-display-name-save"));
    view.unmount();
    await act(async () =>
      settle({ ok: true, data: { profile: { ...PROFILE, displayName: "Lanx" } } }),
    );
    expect(useSession.getState().user?.displayName).toBe("Lanx");
    expect(useToasts.getState().items).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("the scroll region has its own accessible name, not the title's", async () => {
    mockApi();
    renderScreen();
    const region = await screen.findByTestId("profile-scroll");
    expect(region).toHaveAttribute("role", "region");
    expect(region).toHaveAccessibleName("Profile details");
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveTextContent("Profile details");
  });

  it("keeps what was typed while the name save was running", async () => {
    mockApi();
    let settle: (r: ApiResult<UpdateProfileResponse>) => void = () => undefined;
    vi.spyOn(api, "patchProfile").mockImplementation(() => new Promise((r) => (settle = r)));
    renderScreen();
    const input = await screen.findByTestId("profile-display-name");
    await userEvent.type(input, "ab");
    await userEvent.click(screen.getByTestId("profile-display-name-save"));
    await userEvent.type(input, "cd");
    await act(async () =>
      settle({ ok: true, data: { profile: { ...PROFILE, displayName: "Lanab" } } }),
    );
    expect(input).toHaveValue("Lanabcd");
    expect(useSession.getState().user?.displayName).toBe("Lanab");
  });

  it("a rejecting client ends in the error state, not in loading", async () => {
    mockApi();
    vi.spyOn(api, "getProfile").mockRejectedValue(new Error("boom"));
    renderScreen();
    expect(await screen.findByTestId("profile-error")).toBeInTheDocument();
  });

  it("a level without progress says it was not played", async () => {
    mockApi();
    renderScreen();
    const row = await screen.findByTestId("profile-level-night-market");
    expect(row).toHaveTextContent("Not played yet");
    expect(row).toHaveAttribute("data-matches", "0");
  });

  it("a brand-new account shows the empty recent list and no See all", async () => {
    mockApi({
      profile: okProfile({ ...PROFILE, matchesPlayed: 0, bestScore: 0, totalStars: 0 }, []),
    });
    renderScreen();
    expect(await screen.findByTestId("profile-no-matches")).toHaveTextContent("No matches yet");
    expect(screen.queryByTestId("profile-see-all")).toBeNull();
    expect(screen.getByTestId("profile-total-matches")).toHaveTextContent("0");
  });

  it("lists the recent matches and See all goes to the history", async () => {
    mockApi({ matches: [match(1), match(2, { personalBest: true })] });
    renderScreen();
    expect(await screen.findByTestId("profile-recent-m-1")).toHaveTextContent("101");
    expect(
      within(screen.getByTestId("profile-recent-m-2")).getByText("New best"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByTestId("profile-see-all"));
    expect(await screen.findByTestId("history-page")).toBeInTheDocument();
  });

  it('display name "a" shows too_short and Save is aria-disabled', async () => {
    const { patchProfile } = mockApi();
    renderScreen();
    const input = await screen.findByTestId("profile-display-name");
    await userEvent.clear(input);
    await userEvent.type(input, "a");
    expect(screen.getByTestId("profile-display-name-error")).toHaveTextContent("At least 2");
    const save = screen.getByTestId("profile-display-name-save");
    expect(save).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(save);
    expect(patchProfile).not.toHaveBeenCalled();
  });

  it("Save is disabled while the name is unchanged", async () => {
    mockApi();
    renderScreen();
    await screen.findByTestId("profile-display-name");
    expect(screen.getByTestId("profile-display-name-save")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("a valid name is saved, the session user is updated and a toast says so", async () => {
    const { patchProfile } = mockApi({
      patch: { ok: true, data: { profile: { ...PROFILE, displayName: "Lan Anh" } } },
    });
    renderScreen();
    const input = await screen.findByTestId("profile-display-name");
    await userEvent.clear(input);
    await userEvent.type(input, "  Lan Anh ");
    await userEvent.click(screen.getByTestId("profile-display-name-save"));
    expect(patchProfile).toHaveBeenCalledWith({ displayName: "Lan Anh" });
    await waitFor(() => expect(useSession.getState().user?.displayName).toBe("Lan Anh"));
    expect(useToasts.getState().items.map((i) => [i.variant, i.text])).toEqual([
      ["success", "Profile updated!"],
    ]);
    expect(input).toHaveValue("Lan Anh");
  });

  it("a 400 on the name puts the server's code on the field and keeps the user", async () => {
    mockApi({ patch: fail(400, "validation", { displayName: "invalid_chars" }) });
    renderScreen();
    const input = await screen.findByTestId("profile-display-name");
    await userEvent.type(input, "x");
    await userEvent.click(screen.getByTestId("profile-display-name-save"));
    expect(await screen.findByTestId("profile-display-name-error")).toHaveTextContent(
      "Contains characters that aren't allowed",
    );
    expect(useSession.getState().user?.displayName).toBe("Lan");
    expect(useToasts.getState().items).toEqual([]);
  });

  it("the server's error on the name follows the language", async () => {
    mockApi({ patch: fail(400, "validation", { displayName: "invalid_chars" }) });
    renderScreen();
    await userEvent.type(await screen.findByTestId("profile-display-name"), "x");
    await userEvent.click(screen.getByTestId("profile-display-name-save"));
    await screen.findByTestId("profile-display-name-error");
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("profile-display-name-error")).toHaveTextContent(
      createT("vi")("fieldError.invalid_chars_other"),
    );
  });

  it("another failure of the name save shows an error toast", async () => {
    mockApi({ patch: fail(0, "network") });
    renderScreen();
    const input = await screen.findByTestId("profile-display-name");
    await userEvent.type(input, "x");
    await userEvent.click(screen.getByTestId("profile-display-name-save"));
    await waitFor(() => expect(useToasts.getState().items[0]?.variant).toBe("error"));
  });

  it("clicking a chef saves it at once and updates the session user", async () => {
    const { patchProfile } = mockApi({
      patch: { ok: true, data: { profile: { ...PROFILE, chefId: "mango" } } },
    });
    renderScreen();
    await userEvent.click(await screen.findByTestId("profile-chef-mango"));
    expect(patchProfile).toHaveBeenCalledWith({ chefId: "mango" });
    expect(screen.getByTestId("profile-chef-mango")).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(useSession.getState().user?.chefId).toBe("mango"));
  });

  it("a failed chef save goes back to the old chef and says so", async () => {
    mockApi({ patch: fail(500, "internal") });
    renderScreen();
    await userEvent.click(await screen.findByTestId("profile-chef-mango"));
    await waitFor(() =>
      expect(screen.getByTestId("profile-chef-tomato")).toHaveAttribute("aria-selected", "true"),
    );
    expect(screen.getByTestId("profile-chef-mango")).toHaveAttribute("aria-selected", "false");
    expect(useSession.getState().user?.chefId).toBe("tomato");
    expect(useToasts.getState().items[0]?.variant).toBe("error");
  });

  it("a failed load shows the message and Try again loads it again", async () => {
    const { getProfile } = mockApi();
    getProfile.mockResolvedValueOnce(fail(500, "internal"));
    renderScreen();
    expect(await screen.findByTestId("profile-error")).toHaveTextContent(
      "Couldn't load your profile.",
    );
    await userEvent.click(screen.getByTestId("profile-retry"));
    expect(await screen.findByTestId("profile-username")).toBeInTheDocument();
    expect(getProfile).toHaveBeenCalledTimes(2);
  });

  it("shows a loading state first, marked as not ready until the profile is there", async () => {
    mockApi();
    renderScreen();
    expect(screen.getByTestId("profile-loading")).toHaveAttribute("data-waiting");
    expect(screen.getByTestId("profile-loading")).toHaveClass("kc-late");
    await waitFor(() => expect(screen.queryByTestId("profile-loading")).toBeNull());
  });

  it("is in Vietnamese when the language is", async () => {
    useLanguage.getState().setLang("vi");
    mockApi();
    renderScreen();
    expect(await screen.findByRole("heading", { level: 1, name: "Hồ sơ" })).toBeInTheDocument();
    expect(screen.getByTestId("profile-level-night-market")).toHaveTextContent("Chưa chơi lần nào");
  });
});
