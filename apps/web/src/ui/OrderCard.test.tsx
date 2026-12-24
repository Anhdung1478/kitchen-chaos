import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listRecipes } from "@kc/game-content";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MessageKey } from "../i18n/types";
import { createT } from "../i18n/translate";
import { contrastRatio } from "./contrast";
import { OrderCard, setOrderBar, type OrderCardData } from "./OrderCard";

const ORDER: OrderCardData = {
  id: 7,
  recipeId: "fried-rice",
  title: "Fried rice",
  container: "plate",
  components: [
    {
      key: "a",
      ingredientId: "egg",
      icon: <span>egg</span>,
      state: "cooked",
      method: "fry",
      todo: ["fry"],
    },
    {
      key: "b",
      ingredientId: "onion",
      icon: <span>onion</span>,
      state: "chopped",
      method: null,
      todo: ["chop"],
    },
    {
      key: "c",
      ingredientId: "rice",
      icon: <span>rice</span>,
      state: "raw",
      method: null,
      todo: [],
    },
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
  it("shows the dish's picture beside its name, and no mark of a bowl or a plate", () => {
    const icon = <span data-testid="dish">dish</span>;
    render(<OrderCard order={{ ...ORDER, icon, label: "Fried rice: Egg" }} />);
    const head = screen.getByTestId("dish").closest("[aria-hidden='true']");
    expect(head?.nextElementSibling).toHaveTextContent("Fried rice");
    expect(screen.getByText("Fried rice").parentElement?.querySelector("svg")).toBeNull();
  });

  it("keeps the dark ink of the ticket readable on every part of its paper", () => {
    const css = readFileSync(join(import.meta.dirname, "OrderCard.module.css"), "utf8");
    const ink = /\.card\s*\{[^}]*\n\s*color: (#[0-9a-f]{6});/.exec(css)?.[1] ?? "";
    const paper = [
      .../\.paper\s*\{[^}]*linear-gradient\(180deg, (#[0-9a-f]{6}), (#[0-9a-f]{6})\)/
        .exec(css)!
        .slice(1),
    ];
    expect(paper).toHaveLength(2);
    for (const face of paper) expect(contrastRatio(ink, face)).toBeGreaterThanOrEqual(7);
  });

  it("marks a long name, which gets more room in a small window", () => {
    const card = (title: string) => {
      const { unmount } = render(<OrderCard order={{ ...ORDER, title }} testId="o" />);
      const long = screen.getByTestId("o").hasAttribute("data-long");
      unmount();
      return long;
    };
    expect(card("Cơm thịt nướng dưa chuột")).toBe(true);
    expect(card("Pork & cucumber bánh mì")).toBe(true);
    expect(card("Fried rice")).toBe(false);
  });

  it("shows the dish and the steps of each ingredient", () => {
    render(<OrderCard order={ORDER} testId="o" />);
    expect(screen.getByRole("group", { name: "Fried rice" })).toHaveAttribute(
      "data-status",
      "active",
    );
    expect(screen.getByRole("img", { name: "Cooked" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Chopped" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Fry" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Raw" })).not.toBeInTheDocument();
    expect(screen.getByTestId("o")).toHaveAttribute("data-container", "plate");
  });

  it("is named by its label (dish and ingredients) when it has one", () => {
    render(<OrderCard order={{ ...ORDER, label: "Fried rice: Egg, Onion, Rice" }} />);
    expect(screen.getByRole("group", { name: "Fried rice: Egg, Onion, Rice" })).toBeInTheDocument();
  });

  it("leaves the dish and ingredient names to its label: the content does not repeat them", () => {
    render(<OrderCard order={{ ...ORDER, label: "Fried rice: Egg, Onion, Rice" }} />);
    for (const name of ["Fried rice", "egg", "onion", "rice"]) {
      expect(screen.getByText(name).closest("[aria-hidden='true']")).not.toBeNull();
    }
    // The methods are still read, in the order of the ingredients.
    expect(screen.getByRole("img", { name: "Fry" })).toBeInTheDocument();
  });

  it("draws the steps in their order under each picture, and none for what is used raw", () => {
    const pork = { ...ORDER.components[0]!, key: "d", method: "grill" as const };
    const components = [...ORDER.components, { ...pork, todo: ["chop", "grill"] as const }];
    const { container } = render(<OrderCard order={{ ...ORDER, components }} />);
    const strips = [...container.querySelectorAll("li > span:nth-child(2)")];
    expect(
      strips.map((s) =>
        [...s.querySelectorAll("[data-step]")].map((g) => g.getAttribute("data-step")),
      ),
    ).toEqual([["fry"], ["chop"], [], ["chop", "grill"]]);
    // A strip with nothing in it shows a dash, drawn by the stylesheet.
    expect(strips[2]?.childElementCount).toBe(0);
    expect(strips[2]?.textContent).toBe("");
  });

  it("never moves the card of an urgent order: only the glow behind it pulses", () => {
    const css = readFileSync(join(import.meta.dirname, "OrderCard.module.css"), "utf8");
    expect(css).toMatch(
      /\.card:has\(\.fill\[data-urgent\]\)::before\s*\{\s*animation:[^}]*glow 800ms/,
    );
    expect(/@keyframes glow\s*\{[\s\S]*?\n\}/.exec(css)?.[0]).not.toMatch(/transform/);
    expect(css).not.toMatch(/vibrate/);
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
    // Two lines beside the dish's picture hold either at any HUD size.
    expect(longest(names("en"))).toBe("Pork & cucumber bánh mì"); // 23 characters
    expect(longest(names("vi"))).toBe("Cơm thịt nướng dưa chuột"); // 24 characters
    const css = readFileSync(join(import.meta.dirname, "OrderCard.module.css"), "utf8");
    const title = /\.title\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(title).toMatch(/font-size: max\(14px, calc\(11px \/ var\(--hud-scale, 1\)\)\)/);
    expect(title).toMatch(/-webkit-line-clamp: 2/);
  });
});
