import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listRecipes } from "@kc/game-content";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MessageKey } from "../i18n/types";
import { createT } from "../i18n/translate";
import { componentRow } from "./hudLayout";
import { OrderCard, setOrderBar, type OrderCardData } from "./OrderCard";

const ORDER: OrderCardData = {
  id: 7,
  recipeId: "fried-rice",
  title: "Fried rice",
  icon: <span>R</span>,
  components: [
    { key: "a", icon: <span>egg</span>, state: "cooked", method: "fry" },
    { key: "b", icon: <span>onion</span>, state: "chopped", method: null },
    { key: "c", icon: <span>rice</span>, state: "raw", method: null },
  ],
};

describe("setOrderBar", () => {
  it("sets the width and colour class", () => {
    const el = document.createElement("div");
    setOrderBar(el, 0.7);
    expect(el.style.width).toBe("70%");
    expect(el).toHaveClass("ok");
    expect(el).not.toHaveClass("urgent");
    setOrderBar(el, 0.5);
    expect(el.style.width).toBe("50%");
    expect(el).toHaveClass("warn");
    expect(el).not.toHaveClass("ok");
    setOrderBar(el, 0.2);
    expect(el.style.width).toBe("20%");
    expect(el).toHaveClass("danger", "urgent");
    expect(el).not.toHaveClass("warn");
    setOrderBar(el, 0.9);
    expect(el).toHaveClass("ok");
    expect(el).not.toHaveClass("danger");
    expect(el).not.toHaveClass("urgent");
  });

  it("writes data-tier and data-urgent across both thresholds, down and back up", () => {
    const el = document.createElement("div");
    const read = () => [el.dataset.tier, el.dataset.urgent, el.className];
    setOrderBar(el, 0.9);
    expect(read()).toEqual(["ok", undefined, "ok"]);
    setOrderBar(el, 0.5);
    expect(read()).toEqual(["warn", undefined, "warn"]);
    setOrderBar(el, 0.2);
    expect(el.dataset.tier).toBe("danger");
    expect(el.dataset.urgent).toBe("true");
    expect(el).toHaveClass("danger", "urgent");
    setOrderBar(el, 0.5);
    expect(read()).toEqual(["warn", undefined, "warn"]);
    setOrderBar(el, 0.8);
    expect(read()).toEqual(["ok", undefined, "ok"]);
  });

  it("treats NaN as empty", () => {
    const el = document.createElement("div");
    setOrderBar(el, Number.NaN);
    expect(el.style.width).toBe("0%");
    expect(el.dataset.tier).toBe("danger");
    expect(el.dataset.urgent).toBe("true");
  });

  it("handles the thresholds and clamps", () => {
    const el = document.createElement("div");
    setOrderBar(el, 1 / 3);
    expect(el).toHaveClass("danger");
    setOrderBar(el, 2 / 3);
    expect(el).toHaveClass("warn");
    setOrderBar(el, -1);
    expect(el.style.width).toBe("0%");
  });
});

describe("OrderCard", () => {
  it("shows the dish, state badges and method icons", () => {
    render(<OrderCard order={ORDER} testId="o" />);
    expect(screen.getByRole("article", { name: "Fried rice" })).toHaveAttribute(
      "data-status",
      "active",
    );
    expect(screen.getByRole("img", { name: "Cooked" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Chopped" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Fry" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Raw" })).not.toBeInTheDocument();
  });

  it("is named by its label (dish and ingredients) when it has one", () => {
    render(<OrderCard order={{ ...ORDER, label: "Fried rice: Egg, Onion, Rice" }} />);
    expect(
      screen.getByRole("article", { name: "Fried rice: Egg, Onion, Rice" }),
    ).toBeInTheDocument();
  });

  it("leaves the dish and ingredient names to its label: the content does not repeat them", () => {
    render(<OrderCard order={{ ...ORDER, label: "Fried rice: Egg, Onion, Rice" }} />);
    for (const name of ["Fried rice", "egg", "onion", "rice"]) {
      expect(screen.getByText(name).closest("[aria-hidden='true']")).not.toBeNull();
    }
    // The method badges are still read, in the order of the ingredients.
    expect(screen.getByRole("img", { name: "Fry" })).toBeInTheDocument();
  });

  it("shows one bigger badge per ingredient in the small HUD: the method stands for cooked", () => {
    const css = readFileSync(join(import.meta.dirname, "OrderCard.module.css"), "utf8");
    const small = ':global\\(\\[data-size="small"\\]\\)';
    expect(css).toMatch(
      new RegExp(`${small} \\.state:has\\(\\+ \\.method\\)\\s*\\{[^}]*display:\\s*none`),
    );
    const size = new RegExp(
      `${small} \\.state,\\s*${small} \\.method\\s*\\{[^}]*height:\\s*(\\d+)px`,
    ).exec(css);
    expect(Number(size?.[1])).toBeGreaterThan(20);
    // It still fits under the narrowest cell of a four-ingredient card.
    expect(Number(size?.[1])).toBeLessThanOrEqual(componentRow(4).cell);
  });

  it("keeps the badges in a row under each icon, never over it", () => {
    const { container } = render(<OrderCard order={ORDER} />);
    const badges = [...container.querySelectorAll("li > span:nth-child(2)")];
    expect(badges).toHaveLength(3);
    expect(badges[0]?.childElementCount).toBe(2);
    expect(badges[1]?.childElementCount).toBe(1);
    expect(badges[2]?.childElementCount).toBe(0);
    const css = readFileSync(join(import.meta.dirname, "OrderCard.module.css"), "utf8");
    expect(css).not.toMatch(/\.(state|method)\s*\{[^}]*position:\s*absolute/);
  });

  it("shows the tooltip to the pointer only: not focusable, not read twice", () => {
    const components = ORDER.components.map((c) => ({ ...c, name: "Egg", steps: "Fry (Pan)" }));
    const { container } = render(<OrderCard order={{ ...ORDER, components }} />);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    for (const el of screen.getAllByText("Fry (Pan)"))
      expect(el.parentElement).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("[tabindex], button")).toBeNull();
    const cells = [...container.querySelectorAll("li")];
    expect(cells.map((li) => li.style.getPropertyValue("--cell-index"))).toEqual(["0", "1", "2"]);
  });

  it("hands the bar element to barRef and reflects the status", () => {
    let bar: HTMLDivElement | null = null;
    render(
      <OrderCard
        order={ORDER}
        status="served"
        barRef={(el) => {
          bar = el;
        }}
        testId="o"
      />,
    );
    expect(bar).toBeInstanceOf(HTMLDivElement);
    expect(screen.getByTestId("o")).toHaveAttribute("data-status", "served");
  });
});

describe("OrderCard dish names", () => {
  it("lists the longest dish names in English and Vietnamese and gives them two lines", () => {
    const names = (lang: "en" | "vi") => {
      const t = createT(lang);
      return listRecipes().map((r) => t(`recipe.${r.id}` as MessageKey));
    };
    const longest = (list: string[]) => list.reduce((a, b) => (b.length > a.length ? b : a));
    expect(longest(names("en"))).toBe("Pork & cucumber bánh mì"); // 23 characters
    expect(longest(names("vi"))).toBe("Cơm thịt nướng dưa chuột"); // 24 characters
    const css = readFileSync(join(import.meta.dirname, "OrderCard.module.css"), "utf8");
    expect(css).toMatch(/-webkit-line-clamp:\s*2/);
    expect(css).toMatch(/text-wrap:\s*balance/);
  });
});
