import { render, screen, within } from "@testing-library/react";
import { getLevel, getRecipe } from "@kc/game-content";
import { selectProfile } from "@kc/game-core";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import type { MessageKey } from "../../i18n/types";
import { showPictures } from "../../test/pictures";
import { buildOrderCardData } from "../hud/orderCardData";
import { DifficultyPanel } from "./DifficultyPanel";

/** Star scores that a test shows instead of the level's own. */
const shown = vi.hoisted(() => ({ stars: null as [number, number, number] | null }));

vi.mock("@kc/game-core", async (importOriginal) => {
  const core = await importOriginal<typeof import("@kc/game-core")>();
  const selectProfileShown: typeof core.selectProfile = (...args) => {
    const profile = core.selectProfile(...args);
    return shown.stars === null ? profile : { ...profile, starThresholds: shown.stars };
  };
  return { ...core, selectProfile: selectProfileShown };
});

const ORDER = { id: 0, recipeId: "", duration: 0, expiresAtTick: 0 };

afterEach(() => {
  shown.stars = null;
  act(() => useLanguage.getState().setLang("en"));
});

describe("DifficultyPanel", () => {
  it("shows the starter kitchen's numbers for three chefs", () => {
    render(<DifficultyPanel levelId="starter-kitchen" playerCount={3} />);
    const profile = selectProfile(getLevel("starter-kitchen"), 3);
    const panel = screen.getByTestId("lobby-difficulty");
    expect(panel).toHaveAttribute("data-player-count", "3");
    expect(within(panel).getByText("With 3 chefs")).toBeInTheDocument();
    expect(
      within(panel).getByText(`New order every ${profile.orderInterval} s`),
    ).toBeInTheDocument();
    expect(
      within(panel).getByText(`Up to ${profile.maxActiveOrders} orders at once`),
    ).toBeInTheDocument();
    for (const score of profile.starThresholds) {
      expect(within(panel).getByText(String(score))).toBeInTheDocument();
    }
    expect(within(panel).getAllByRole("img", { name: /star/i })).toHaveLength(3);
    const rows = within(within(panel).getByTestId("lobby-difficulty-menu")).getAllByRole(
      "listitem",
    );
    const menu = getLevel("starter-kitchen").menu;
    expect(rows).toHaveLength(menu.length);
    for (const [i, id] of menu.entries()) {
      const row = rows[i] as HTMLElement;
      expect(
        within(row).getByText(createT("en")(`recipe.${id}` as MessageKey)),
      ).toBeInTheDocument();
      expect(within(row).getByText(/Easy|Medium|Hard/)).toBeInTheDocument();
    }
    expect(within(panel).getByText(/Match length: \d+:\d\d/)).toBeInTheDocument();
  });

  it.each([
    ["starter-kitchen", 2, "Orders wait 48–76 s"],
    // A factor of 6.8 on the recipes' own times: it says nothing without them.
    ["crater-kitchen", 1, "Orders wait 306–340 s"],
  ] as const)("says in seconds how long the orders of %s wait for %i", (id, count, text) => {
    const waits = getLevel(id).menu.map(
      (dish) =>
        getRecipe(dish).deadlineSeconds * selectProfile(getLevel(id), count).deadlineMultiplier,
    );
    expect(text).toContain(` ${Math.round(Math.min(...waits))}–${Math.round(Math.max(...waits))} `);
    render(<DifficultyPanel levelId={id} playerCount={count} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("shows one chef the one-player numbers, in the singular", () => {
    render(<DifficultyPanel levelId="starter-kitchen" playerCount={1} />);
    const profile = selectProfile(getLevel("starter-kitchen"), 1);
    const panel = screen.getByTestId("lobby-difficulty");
    expect(within(panel).getByText("With 1 chef")).toBeInTheDocument();
    for (const score of profile.starThresholds) {
      expect(within(panel).getByText(String(score))).toBeInTheDocument();
    }
  });

  it("is in Vietnamese with the Vietnamese dish names", () => {
    act(() => useLanguage.getState().setLang("vi"));
    render(<DifficultyPanel levelId="starter-kitchen" playerCount={3} />);
    const panel = screen.getByTestId("lobby-difficulty");
    expect(within(panel).getByText(/^Cứ \d+ giây có đơn mới$/)).toBeInTheDocument();
    for (const id of getLevel("starter-kitchen").menu) {
      expect(
        within(panel).getByText(createT("vi")(`recipe.${id}` as MessageKey)),
      ).toBeInTheDocument();
    }
  });

  it.each(["en", "vi"] as const)("shows each dish's ingredients and names the row (%s)", (lang) => {
    act(() => useLanguage.getState().setLang(lang));
    render(<DifficultyPanel levelId="night-market" playerCount={2} />);
    const t = createT(lang);
    const rows = within(screen.getByTestId("lobby-difficulty-menu")).getAllByRole("listitem");
    for (const [i, id] of getLevel("night-market").menu.entries()) {
      const row = rows[i] as HTMLElement;
      // Read as content, not as a label: name, ingredients and difficulty, each once.
      expect(row).not.toHaveAttribute("aria-label");
      const data = buildOrderCardData(t, { ...ORDER, recipeId: id });
      const difficulty = t(`difficulty.recipeDifficulty.${getRecipe(id).difficulty}`);
      const contents = data.label?.slice(`${data.title}: `.length) ?? "";
      expect(row.textContent).toBe(`${data.title}${contents}${difficulty}`);
      expect(within(row).getByText(contents)).toHaveClass("kc-visually-hidden");
      expect(row.querySelectorAll("[data-ingredient]")).toHaveLength(
        getRecipe(id).components.length,
      );
    }
  });

  it("follows the player count and lists extra stations only for teams that get them", () => {
    const { rerender } = render(<DifficultyPanel levelId="night-market" playerCount={2} />);
    const panel = () => screen.getByTestId("lobby-difficulty");
    expect(within(panel()).queryByText(/Extra stations/)).toBeNull();
    rerender(<DifficultyPanel levelId="night-market" playerCount={4} />);
    expect(panel()).toHaveAttribute("data-player-count", "4");
    expect(within(panel()).getByText("With 4 chefs")).toBeInTheDocument();
    expect(within(panel()).getByText(/Extra stations/)).toBeInTheDocument();
  });

  it("shows the map of the chosen kitchen for as many chefs, beside its number and name", () => {
    render(<DifficultyPanel levelId="first-grill" playerCount={2} />);
    const map = screen.getByRole("img", { name: "Map of First Grill for 2 chefs" });
    expect(map).toBe(screen.getByTestId("lobby-minimap-first-grill"));
    expect(screen.getByRole("heading", { level: 3 })).toHaveAccessibleName("1-1 First Grill");
  });

  it("lights as many chilies as the dish is hard, and shows its ingredients raw", () => {
    showPictures();
    render(<DifficultyPanel levelId="starter-kitchen" playerCount={1} />);
    const rows = within(screen.getByTestId("lobby-difficulty-menu")).getAllByRole("listitem");
    for (const [i, id] of getLevel("starter-kitchen").menu.entries()) {
      const row = rows[i] as HTMLElement;
      const recipe = getRecipe(id);
      expect(row.querySelectorAll('[data-lit="true"]')).toHaveLength(recipe.difficulty);
      expect(row.querySelectorAll('[data-lit="false"]')).toHaveLength(3 - recipe.difficulty);
      expect(
        [...row.querySelectorAll("[data-ingredient] [data-model]")].map((e) =>
          e.getAttribute("data-model"),
        ),
      ).toEqual(recipe.components.map((c) => `ingredient:${c.ingredient}:raw`));
    }
  });

  it("groups the thousands of a star threshold as the language does", () => {
    // No stage asks for a thousand points now, but one may.
    shown.stars = [60, 655, 1210];
    const { container } = render(<DifficultyPanel levelId="night-market" playerCount={4} />);
    const last = () => container.querySelector(".targets li:last-child .kc-num");
    expect(last()?.textContent).toBe("1,210");
    act(() => useLanguage.getState().setLang("vi"));
    expect(last()?.textContent).toBe("1.210");
  });

  it("does not throw for a level the content does not know", () => {
    render(<DifficultyPanel levelId="nowhere" playerCount={2} />);
    expect(screen.getByTestId("lobby-difficulty")).toHaveTextContent("nowhere");
  });
});
