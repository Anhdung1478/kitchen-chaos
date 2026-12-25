import { getRecipe, listLevels, listRecipes, TUNING } from "@kc/game-content";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";
import { sheetPlans } from "../../../pictures/keys";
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
      "nguyên liệu rơi xuống một quầy trống ở phía nó rơi. Hết quầy trống thì mất luôn.",
    );
    expect(screen.getByTestId("howto-section-tips")).not.toHaveTextContent("nhãn");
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
    // The left and the right Shift: one keycap for what is one word.
    expect(within(dash).getAllByText("Shift")).toHaveLength(1);
  });

  it("follows pork and bread from crate to window in five picture rows", () => {
    renderScreen();
    const rows = within(screen.getByTestId("howto-section-loop")).getAllByTestId(
      /^howto-pictures-/,
    );
    const shown = rows.map((row) =>
      [...row.querySelectorAll("[data-picture], [data-glyph], [data-step]")].map(
        (el) =>
          el.getAttribute("data-picture") ??
          el.getAttribute("data-glyph") ??
          el.getAttribute("data-step"),
      ),
    );
    expect(shown).toEqual([
      ["ingredient:pork:raw", "chop", "ingredient:pork:chopped"],
      ["ingredient:pork:chopped", "grill", "ingredient:pork:cooked:grill"],
      ["ingredient:bread:cooked:grill", "ingredient:pork:cooked:grill", "dish:banh-mi-pork"],
      ["dish:banh-mi-pork", "window"],
      ["dirtyPlate", "sink", "rack"],
    ]);
    const score = getRecipe("banh-mi-pork").baseScore + TUNING.tipHigh;
    expect(rows[3]?.textContent).toBe(`+${score}`);
    // Every one of them is in the pipeline's list for the food sheet. Whether the shipped sheet has
    // them is for pictures.test.ts.
    const drawn = sheetPlans().find((plan) => plan.name === "food")?.keys;
    for (const key of shown.flat().filter((k) => k?.includes(":"))) expect(drawn).toContain(key);
    // The words under them say the same: the pictures are not read aloud.
    for (const row of rows) expect(row).toHaveAttribute("aria-hidden", "true");
  });

  it.each([
    ["en", "Clean ones land on the rack beside it.", "takes food right where it stands"],
    ["vi", "Chén sạch sẽ nằm trên kệ úp bên cạnh.", "nhận đồ ăn ngay tại chỗ"],
  ] as const)(
    "says where washed dishes go and what the last of a stack does in %s",
    (lang, rack, last) => {
      useLanguage.getState().setLang(lang);
      renderScreen();
      expect(screen.getByTestId("howto-section-loop")).toHaveTextContent(rack);
      expect(screen.getByTestId("howto-section-tips")).toHaveTextContent(last);
    },
  );

  it("shows preparing and cooking by the glyphs of the legend", () => {
    renderScreen();
    const loop = screen.getByTestId("howto-section-loop");
    expect(
      [...loop.querySelectorAll("h3")].flatMap((h) =>
        [...(h.parentElement?.querySelectorAll("[data-step]") ?? [])].map((el) =>
          el.getAttribute("data-step"),
        ),
      ),
    ).toEqual(["chop", "boil"]);
    expect(loop.querySelector('[data-icon="knife"], [data-icon="pot"]')).toBeNull();
  });

  it("badges a cooked component with its method and state, and names the kitchens", () => {
    renderScreen();
    const ramen = screen.getByTestId("howto-recipe-ramen");
    expect(within(ramen).getAllByTitle("Boil")[0]).toBeInTheDocument();
    expect(within(ramen).getAllByTitle("Cooked")[0]).toBeInTheDocument();
    expect(
      within(screen.getByTestId("howto-family-ramen")).getByText("Served in a bowl"),
    ).toBeInTheDocument();
    expect(within(ramen).getByText(/Found in: .*Final Night/)).toBeInTheDocument();
  });

  it("groups the dishes under six family headings", () => {
    renderScreen();
    const names = ["Bánh mì", "Rice", "Phở", "Rolls", "Ramen", "Curry"];
    const section = screen.getByTestId("howto-section-recipes");
    expect(
      within(section)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(names);
    const rolls = screen.getByTestId("howto-family-rolls");
    expect(within(rolls).getByTestId("howto-recipe-spring-rolls")).toBeInTheDocument();
    expect(within(rolls).queryByTestId("howto-recipe-ramen")).toBeNull();
  });

  it("jumps to a family with a button, moving the focus to its heading", () => {
    renderScreen();
    const nav = screen.getByRole("navigation", { name: "Jump to a family" });
    fireEvent.click(within(nav).getByRole("button", { name: "Curry" }));
    expect(screen.getByRole("heading", { name: "Curry" })).toHaveFocus();
  });

  it("says where a dish is found only when a kitchen has it", () => {
    renderScreen();
    for (const r of listRecipes()) {
      const found = listLevels().some((l) => l.menu.includes(r.id));
      const card = screen.getByTestId(`howto-recipe-${r.id}`);
      expect(within(card).queryByText(/Found in/) !== null).toBe(found);
    }
  });

  it("reads each dish and each ingredient, with its method, once", () => {
    useLanguage.getState().setLang("vi");
    renderScreen();
    const card = screen.getByTestId("howto-recipe-fried-rice");
    expect(card).not.toHaveAttribute("aria-label");
    expect(within(card).getAllByRole("heading")).toHaveLength(1);
    const names = within(card)
      .getAllByRole("img")
      .map((img) => img.getAttribute("aria-label") ?? img.getAttribute("alt"));
    // One picture per ingredient; the dish picture and the badges repeat nothing.
    expect(names.map((n) => n?.split(":")[0])).toEqual([
      "Cơm",
      "Trứng chiên",
      "Cà rốt thái",
      "Hành tây thái",
    ]);
    expect(names[1]).toContain("Chiên");
  });

  it("is a scroll region reachable by keyboard", () => {
    renderScreen();
    expect(screen.getByTestId("howto-scroll")).toHaveAttribute("tabindex", "0");
  });

  it("says in both languages that bread holds fillings and that serving needs a plate", () => {
    const { unmount } = renderScreen();
    expect(screen.getByTestId("howto-section-tips")).toHaveTextContent(
      "Grilled bread holds up to 3 fillings without a plate. You still need a plate to serve it.",
    );
    unmount();
    useLanguage.getState().setLang("vi");
    renderScreen();
    expect(screen.getByTestId("howto-section-tips")).toHaveTextContent("tối đa 3 món");
  });

  it("shows the throw and gangplank tips in both languages", () => {
    const { unmount } = renderScreen();
    const tips = screen.getByTestId("howto-section-tips");
    expect(tips).toHaveTextContent("catches it");
    expect(tips).toHaveTextContent("on a free counter on the side where it came down");
    expect(tips).toHaveTextContent("With no counter free, it is lost.");
    expect(tips).not.toHaveTextContent("label");
    expect(tips).toHaveTextContent("pushed to the nearer deck");
    unmount();
    useLanguage.getState().setLang("vi");
    renderScreen();
    const vi = screen.getByTestId("howto-section-tips");
    expect(vi).toHaveTextContent("sẽ bắt được");
    expect(vi).toHaveTextContent("đẩy về bên gần nhất");
  });

  it.each([
    ["en", ["gangplank", "Busy Street", "A blinking sign", "Sky Balloons", "Volcano Rim"]],
    ["vi", ["cầu ván", "Phố Đông Người", "Biển báo", "Khinh Khí Cầu", "Miệng Núi Lửa"]],
  ] as const)("shows the four new tips after the gangplank's in %s", (lang, marks) => {
    useLanguage.getState().setLang(lang);
    renderScreen();
    const tips = within(screen.getByTestId("howto-section-tips"))
      .getAllByRole("listitem")
      .map((li) => li.textContent ?? "");
    const at = tips.findIndex((tip) => tip.includes(marks[0]));
    marks.forEach((mark, i) => expect(tips[at + i]).toContain(mark));
    expect(tips[at + 4]).not.toMatch(/\{prepare\}/);
  });

  it("names the kitchens of a Vietnamese recipe card", () => {
    useLanguage.getState().setLang("vi");
    renderScreen();
    const card = screen.getByTestId("howto-recipe-banh-mi");
    expect(card).toHaveTextContent(/Có ở: .*Đêm Hội Chợ/);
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
