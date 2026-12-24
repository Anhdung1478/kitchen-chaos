import { CHAPTERS } from "@kc/game-content";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KITCHEN_URLS } from "../../ui/kitchenPictures";
import { KitchenPreview } from "./KitchenPreview";
import { previewOf } from "./stagePreview";

const box = () => screen.getByTestId("lobby-preview");
const picture = () => box().querySelector("img")?.getAttribute("src") ?? null;
const show = (preview: ReturnType<typeof previewOf>, looking = false) =>
  render(<KitchenPreview preview={preview} playerCount={3} looking={looking} />);

describe("KitchenPreview", () => {
  it.each(CHAPTERS.map((c) => [c.id, c.stages[0] ?? ""] as const))(
    "shows the kitchen of %s with the stage's floor plan and starting places on it",
    (chapter, stage) => {
      show(previewOf(stage, null, [stage], []));
      expect(picture()).toBe(KITCHEN_URLS[chapter]);
      expect(screen.getByTestId(`lobby-minimap-${stage}`)).toBeInTheDocument();
      expect(box().querySelectorAll("[data-spawn]")).toHaveLength(3);
      expect(box()).toHaveTextContent(/^With 3 chefs$/);
    },
  );

  it("has six different pictures", () => {
    expect(new Set(Object.values(KITCHEN_URLS)).size).toBe(6);
  });

  it("names the stage while the player looks through another chapter", () => {
    show(previewOf("first-grill", "night-market", ["first-grill", "pho-stall"], []), true);
    expect(picture()).toBe(KITCHEN_URLS["night-market"]);
    expect(screen.getByTestId("lobby-minimap-pho-stall")).toBeInTheDocument();
    expect(box()).toHaveTextContent("2-1 ");
  });

  it("puts a locked chapter in the dark under a lock, without a plan", () => {
    show(previewOf("first-grill", "volcano-rim", ["first-grill"], []), true);
    expect(picture()).toBe(KITCHEN_URLS["volcano-rim"]);
    expect(box()).toHaveAttribute("data-locked", "true");
    expect(box().querySelector('[data-icon="lock"]')).not.toBeNull();
    expect(box()).toHaveTextContent(/^Locked$/);
    expect(box().querySelector("[data-spawn]")).toBeNull();
  });

  it("fills the box with the plan of a kitchen of no chapter", () => {
    show(previewOf("test-kitchen", null, [], ["test-kitchen"]));
    expect(picture()).toBeNull();
    expect(box().className).toMatch(/planOnly/);
    expect(screen.getByTestId("lobby-minimap-test-kitchen")).toBeInTheDocument();
  });
});

describe("previewOf", () => {
  it("is the chosen stage on its own tab, also when the tab was left and came up again", () => {
    const chosen = { chapter: "starter-kitchen", levelId: "frying-corner", locked: false };
    expect(previewOf("frying-corner", null, [], [])).toEqual(chosen);
    expect(previewOf("frying-corner", "starter-kitchen", [], [])).toEqual(chosen);
  });
});
