import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createT } from "../../i18n/translate";
import { buildOrderCardData } from "./orderCardData";

const ORDER = { id: 5, recipeId: "fried-rice", duration: 80, expiresAtTick: 1000 };

describe("buildOrderCardData", () => {
  it("names the dish in both languages", () => {
    expect(buildOrderCardData(createT("en"), ORDER).title).toBe("Fried rice");
    expect(buildOrderCardData(createT("vi"), ORDER).title).toBe("Cơm chiên");
  });

  it("lists the recipe's four components with their states", () => {
    const data = buildOrderCardData(createT("en"), ORDER);
    expect(data.id).toBe(5);
    expect(data.recipeId).toBe("fried-rice");
    expect(data.components.map((c) => c.state)).toEqual(["cooked", "cooked", "chopped", "chopped"]);
    expect(data.components.map((c) => c.method)).toEqual(["boil", "fry", null, null]);
    expect(new Set(data.components.map((c) => c.key)).size).toBe(4);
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
    expect(screen.getByRole("img", { name: "Chopped Carrot" })).toBeInTheDocument();
  });

  it("does not throw for an unknown recipe", () => {
    const data = buildOrderCardData(createT("en"), { ...ORDER, recipeId: "nope" });
    expect(data.title).toBe("nope");
    expect(data.components).toEqual([]);
  });
});
