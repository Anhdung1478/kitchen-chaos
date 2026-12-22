import { listRecipes } from "@kc/game-content";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { showPictures } from "../../test/pictures";
import { createT } from "../../i18n/translate";
import { buildOrderCardData } from "./orderCardData";

afterEach(() => vi.restoreAllMocks());

const ORDER = { id: 5, recipeId: "fried-rice", duration: 80, expiresAtTick: 1000 };

describe("buildOrderCardData", () => {
  it("names the dish in both languages", () => {
    expect(buildOrderCardData(createT("en"), ORDER).title).toBe("Special fried rice");
    expect(buildOrderCardData(createT("vi"), ORDER).title).toBe("Cơm chiên thập cẩm");
  });

  it("names the card with the dish and each ingredient, once", () => {
    expect(buildOrderCardData(createT("en"), ORDER).label).toBe(
      "Special fried rice: Cooked Rice, Fried Egg, Chopped Carrot, Chopped Onion",
    );
    expect(buildOrderCardData(createT("vi"), ORDER).label).toBe(
      "Cơm chiên thập cẩm: Cơm, Trứng chiên, Cà rốt thái, Hành tây thái",
    );
    expect(buildOrderCardData(createT("en"), { ...ORDER, recipeId: "nope" }).label).toBe("nope");
  });

  it("lists the recipe's four components with their states", () => {
    const data = buildOrderCardData(createT("en"), ORDER);
    expect(data.id).toBe(5);
    expect(data.recipeId).toBe("fried-rice");
    expect(data.components.map((c) => c.state)).toEqual(["cooked", "cooked", "chopped", "chopped"]);
    expect(data.components.map((c) => c.method)).toEqual(["boil", "fry", null, null]);
    expect(new Set(data.components.map((c) => c.key)).size).toBe(4);
  });

  it("says what to fetch and what to do with it, in order, for every recipe", () => {
    const t = createT("en");
    const todo = (recipeId: string) =>
      buildOrderCardData(t, { ...ORDER, recipeId }).components.map((c) => [
        c.ingredientId,
        ...c.todo,
      ]);
    expect(todo("fried-rice")).toEqual([
      ["rice", "boil"],
      ["egg", "fry"],
      ["carrot", "chop"],
      ["onion", "chop"],
    ]);
    expect(todo("banh-mi")[1]).toEqual(["pork", "chop", "grill"]);
    expect(todo("spring-rolls")[0]).toEqual(["rice-paper"]);
    for (const r of listRecipes()) {
      const data = buildOrderCardData(t, { ...ORDER, recipeId: r.id });
      expect(data.container).toBe(r.container);
      // The glyphs say no more and no less than the sentence does.
      for (const c of data.components) {
        expect(c.todo.length === 0).toBe(c.state === "raw");
        expect(c.todo.includes("chop")).toBe(/^Chop/.test(c.steps ?? ""));
        if (c.method) expect(c.todo.at(-1)).toBe(c.method);
      }
    }
  });

  it("labels every icon for a screen reader", () => {
    const data = buildOrderCardData(createT("en"), ORDER);
    render(
      <ul>
        {data.components.map((c) => (
          <li key={c.key}>{c.icon}</li>
        ))}
      </ul>,
    );
    expect(screen.getAllByRole("img")).toHaveLength(4);
    expect(
      screen.getByRole("img", { name: "Chopped Carrot: Chop (Chopping Board)" }),
    ).toBeInTheDocument();
  });

  it("says in the icon's name how to prepare it, the chop before the cooking included", () => {
    const names = (lang: "en" | "vi") => {
      const data = buildOrderCardData(createT(lang), { ...ORDER, recipeId: "banh-mi" });
      const { unmount } = render(
        <div>
          {data.components.map((c) => (
            <span key={c.key}>{c.icon}</span>
          ))}
        </div>,
      );
      const out = screen.getAllByRole("img").map((el) => el.getAttribute("aria-label"));
      unmount();
      for (const [i, c] of data.components.entries()) expect(out[i]).toContain(c.steps);
      return out;
    };
    expect(names("en")[1]).toMatch(/Pork.*: Chop → Grill/);
    expect(names("vi")[1]).toMatch(/: Thái → Nướng \(Vỉ nướng\)$/);
  });

  it("does not throw for an unknown recipe", () => {
    const data = buildOrderCardData(createT("en"), { ...ORDER, recipeId: "nope" });
    expect(data.title).toBe("nope");
    expect(data.components).toEqual([]);
  });

  it("shows the dish and each ingredient raw, as it is fetched, once the pictures have loaded", () => {
    showPictures();
    const data = buildOrderCardData(createT("en"), ORDER);
    const { container } = render(
      <div>
        {data.icon}
        {data.components.map((c) => (
          <span key={c.key}>{c.icon}</span>
        ))}
      </div>,
    );
    const shown = [...container.querySelectorAll("[data-model]")].map((e) =>
      e.getAttribute("data-model"),
    );
    expect(shown).toEqual([
      "dish:fried-rice",
      "ingredient:rice:raw",
      "ingredient:egg:raw",
      "ingredient:carrot:raw",
      "ingredient:onion:raw",
    ]);
    expect(screen.getByRole("img", { name: "Special fried rice" }).tagName).toBe("IMG");
    expect(screen.getByRole("img", { name: "Chopped Carrot: Chop (Chopping Board)" }).tagName).toBe(
      "IMG",
    );
  });

  it("populates ingredient tooltip names and preparation steps in English and Vietnamese", () => {
    const en = buildOrderCardData(createT("en"), ORDER);
    expect(en.components.map((c) => [c.name, c.steps])).toEqual([
      ["Rice → Cooked Rice", "Boil (Pot)"],
      ["Egg → Fried Egg", "Fry (Pan)"],
      ["Carrot", "Chop (Chopping Board)"],
      ["Onion", "Chop (Chopping Board)"],
    ]);

    const vi = buildOrderCardData(createT("vi"), { ...ORDER, recipeId: "banh-mi" });
    expect(vi.components.map((c) => [c.name, c.steps])).toEqual([
      ["Ổ bánh mì", "Nướng (Vỉ nướng)"],
      ["Thịt heo", "Thái → Nướng (Vỉ nướng)"],
      ["Dưa leo", "Thái (Thớt)"],
      ["Cà rốt", "Thái (Thớt)"],
    ]);

    const rolls = buildOrderCardData(createT("en"), { ...ORDER, recipeId: "spring-rolls" });
    expect(rolls.components[0]?.steps).toBe("Use raw");
    expect(rolls.components[1]?.steps).toBe("Steam (Steamer)");
    const cuon = buildOrderCardData(createT("vi"), { ...ORDER, recipeId: "spring-rolls" });
    expect(cuon.components[0]?.steps).toBe("Để nguyên");
  });
});
