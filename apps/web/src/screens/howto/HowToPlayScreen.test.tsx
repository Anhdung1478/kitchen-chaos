import { listLevels, listRecipes } from "@kc/game-content";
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
  it("has the five sections and one card per recipe (37 today)", () => {
    renderScreen();
    for (const id of ["goal", "controls", "loop", "tips", "recipes"]) {
      expect(screen.getByTestId(`howto-section-${id}`)).toBeInTheDocument();
    }
    expect(listRecipes()).toHaveLength(37);
    for (const r of listRecipes()) {
      expect(screen.getByTestId(`howto-recipe-${r.id}`)).toBeInTheDocument();
    }
  });

  it("shows the throw key in Vietnamese with the default bindings", () => {
    useLanguage.getState().setLang("vi");
    renderScreen();
    expect(screen.getByTestId("howto-section-tips")).toHaveTextContent("Bấm Q để ném");
    expect(screen.getByTestId("howto-section-tips")).toHaveTextContent(
      "nếu không, nó rơi lên quầy, thớt, vỉ nướng, vào nồi, chảo hoặc xuống sàn.",
    );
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

  it("shows the throw and gangplank tips in both languages", () => {
    const { unmount } = renderScreen();
    const tips = screen.getByTestId("howto-section-tips");
    expect(tips).toHaveTextContent("catches it");
    expect(tips).toHaveTextContent("pushed to the nearer deck");
    unmount();
    useLanguage.getState().setLang("vi");
    renderScreen();
    const vi = screen.getByTestId("howto-section-tips");
    expect(vi).toHaveTextContent("sẽ bắt được");
    expect(vi).toHaveTextContent("đẩy về bên gần nhất");
  });

  it("names the kitchens of a Vietnamese recipe card", () => {
    useLanguage.getState().setLang("vi");
    renderScreen();
    const card = screen.getByTestId("howto-recipe-banh-mi");
    expect(card).toHaveTextContent("Có ở: Bếp Tập Sự, Chợ Đêm");
  });

  it.each(["en", "vi"] as const)("renders every text in %s without a raw key or id", (lang) => {
    useLanguage.getState().setLang(lang);
    const { container } = renderScreen();
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\b(howto|recipe|level|bindings|stateAdj|method)\.[a-zA-Z]/);
    expect(text).not.toMatch(/\{[a-z]+\}/);
    for (const level of listLevels()) {
      for (const r of listRecipes().filter((x) => level.menu.includes(x.id))) {
        const card = screen.getByTestId(`howto-recipe-${r.id}`);
        expect(card.textContent).not.toContain(level.id);
      }
    }
  });
});
