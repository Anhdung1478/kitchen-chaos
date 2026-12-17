import { listRecipes } from "@kc/game-content";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";
import { BINDING_ACTIONS } from "../../game/bindings";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Lan",
  chefId: "tomato",
};

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={["/how-to-play"]}>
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

describe("HowToPlayScreen", () => {
  it("has the five sections and one card per recipe (6 today)", () => {
    renderScreen();
    for (const id of ["goal", "controls", "loop", "tips", "recipes"]) {
      expect(screen.getByTestId(`howto-section-${id}`)).toBeInTheDocument();
    }
    expect(listRecipes()).toHaveLength(6);
    for (const r of listRecipes()) {
      expect(screen.getByTestId(`howto-recipe-${r.id}`)).toBeInTheDocument();
    }
  });

  it("shows the throw key in Vietnamese with the default bindings", () => {
    useLanguage.getState().setLang("vi");
    renderScreen();
    expect(screen.getByTestId("howto-section-tips")).toHaveTextContent("Bấm Q để ném");
  });

  it("follows a rebinding of throw to R", () => {
    useSettings
      .getState()
      .update((v) => ({ ...v, keyBindings: { ...v.keyBindings, throw: ["KeyR"] } }));
    renderScreen();
    expect(screen.getByTestId("howto-section-tips")).toHaveTextContent("Press R to toss");
  });

  it("lists every action of the bindings with its keys", () => {
    renderScreen();
    const controls = screen.getByTestId("howto-section-controls");
    expect(controls.querySelectorAll("li[data-action]")).toHaveLength(BINDING_ACTIONS.length);
    const dash = controls.querySelector('li[data-action="dash"]') as HTMLElement;
    expect(within(dash).getAllByText("Shift")).toHaveLength(2);
  });

  it("badges a cooked component with its method and state, and names the kitchens", () => {
    renderScreen();
    const ramen = screen.getByTestId("howto-recipe-ramen");
    expect(within(ramen).getAllByTitle("Boil")[0]).toBeInTheDocument();
    expect(within(ramen).getAllByTitle("Cooked")[0]).toBeInTheDocument();
    expect(within(ramen).getByText("Served in a bowl")).toBeInTheDocument();
    expect(within(ramen).getByText(/Found in: .*Floating Restaurant/)).toBeInTheDocument();
  });

  it("is a scroll region reachable by keyboard", () => {
    renderScreen();
    expect(screen.getByTestId("howto-scroll")).toHaveAttribute("tabindex", "0");
  });
});
