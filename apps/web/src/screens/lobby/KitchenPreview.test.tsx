import { CHAPTERS } from "@kc/game-content";
import { fireEvent, render, screen } from "@testing-library/react";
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

  it("says that a stage is not chosen while the player looks through another chapter", () => {
    show(previewOf("first-grill", "night-market", ["first-grill", "pho-stall"], []), true);
    expect(picture()).toBe(KITCHEN_URLS["night-market"]);
    expect(screen.getByTestId("lobby-minimap-pho-stall")).toBeInTheDocument();
    const strip = screen.getByTestId("lobby-looking");
    expect(strip).toHaveTextContent(/^Preview only, not chosen: 2-1 /);
    const plan = screen.getByTestId("lobby-minimap-pho-stall");
    expect(strip.compareDocumentPosition(plan)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("puts a locked chapter in the dark under a lock, without a plan", () => {
    show(previewOf("first-grill", "volcano-rim", ["first-grill"], []), true);
    expect(picture()).toBe(KITCHEN_URLS["volcano-rim"]);
    expect(box()).toHaveAttribute("data-locked", "true");
    expect(box().querySelector('[data-icon="lock"]')).not.toBeNull();
    expect(box()).toHaveTextContent(/^Preview only, not chosen: Volcano RimLocked$/);
    expect(box().querySelector("[data-spawn]")).toBeNull();
  });

  it("fills the box with the plan when the picture does not load, and tries the next one", () => {
    const { rerender } = show(previewOf("first-grill", null, [], []));
    fireEvent.error(box().querySelector("img")!);
    expect(picture()).toBeNull();
    expect(box().className).toMatch(/planOnly/);
    expect(screen.getByTestId("lobby-minimap-first-grill")).toBeInTheDocument();
    rerender(<KitchenPreview preview={previewOf("pho-stall", null, [], [])} playerCount={3} />);
    expect(picture()).toBe(KITCHEN_URLS["night-market"]);
    expect(box().className).not.toMatch(/planOnly/);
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
