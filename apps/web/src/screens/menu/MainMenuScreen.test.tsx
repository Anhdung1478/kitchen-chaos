import { listStages } from "@kc/game-content";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import { api } from "../../net/api";
import type { ProfileResponse } from "../../net/protocol";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";
import { useToasts } from "../../state/toasts";
import { ToastHost } from "../../ui";

const t = createT("en");
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Lan",
  chefId: "tomato",
};
const fetchMock = vi.fn<typeof fetch>();

function renderMenu() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <AppRoutes />
      <ToastHost />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useToasts.setState({ items: [] });
  useSession.setState({ status: "authenticated", user: USER, notice: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("MainMenuScreen", () => {
  it("greets the player and shows the navigation and logout buttons", () => {
    renderMenu();
    expect(screen.getByTestId("menu-greeting")).toHaveTextContent("Hi, Lan!");
    expect(screen.getByRole("img", { name: /Chef Tomato/ })).toBeInTheDocument();
    for (const id of [
      "menu-profile",
      "menu-history",
      "menu-how-to-play",
      "menu-settings",
      "menu-logout",
    ]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
  });

  it("shows the stage reached and the stars, by what was won", async () => {
    vi.spyOn(api, "getProfile").mockResolvedValue({
      ok: true,
      data: {
        profile: {} as ProfileResponse["profile"],
        levelProgress: [
          { levelId: "first-grill", bestScore: 90, bestStars: 2, matchesCompleted: 1 },
        ],
        // As for an account with every stage open: the progress stays what was played.
        openStages: listStages(),
      },
    });
    renderMenu();
    const progress = await screen.findByTestId("menu-progress");
    const total = listStages().length * 3;
    expect(progress).toHaveTextContent(`Stage 1-2·2 of ${total} stars`);
    // The figures stand apart from the words, to be set larger.
    expect([...progress.querySelectorAll(".figure")].map((el) => el.textContent)).toEqual([
      "1-2",
      "2",
      String(total),
    ]);
  });

  it("leaves the progress out when it cannot be read", async () => {
    const getProfile = vi
      .spyOn(api, "getProfile")
      .mockResolvedValue({ ok: false, status: 0, code: "network", fields: {} });
    renderMenu();
    await waitFor(() => expect(getProfile).toHaveBeenCalled());
    expect(screen.queryByTestId("menu-progress")).toBeNull();
  });

  it("opens the Profile and the Match history screens", async () => {
    renderMenu();
    await userEvent.click(screen.getByTestId("menu-profile"));
    expect(await screen.findByRole("heading", { level: 1, name: "Profile" })).toBeInTheDocument();
    await userEvent.click(screen.getByTestId("nav-back"));
    await userEvent.click(await screen.findByTestId("menu-history"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Match history" }),
    ).toBeInTheDocument();
  });

  it("logs out and shows the login screen with the goodbye toast", async () => {
    renderMenu();
    await userEvent.click(screen.getByTestId("menu-logout"));
    expect(await screen.findByTestId("login-submit")).toBeInTheDocument();
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("auth.loggedOut")),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
    expect(useSession.getState()).toMatchObject({ status: "anonymous", user: null });
  });
});
