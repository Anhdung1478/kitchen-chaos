import { CHAPTERS, listStages, type BestStars } from "@kc/game-content";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import type { MessageKey } from "../../i18n/types";
import { LevelPicker } from "./LevelPicker";
import { useLookedAt } from "./stagePreview";

const STARS: BestStars = {
  "first-grill": 3,
  "frying-corner": 1,
  "starter-kitchen": 2,
  "pho-stall": 1,
};
const OPEN = ["first-grill", "frying-corner", "starter-kitchen", "pho-stall", "steam-corner"];
const onChange = vi.fn();
/** A stage's English name, from the catalogue: renaming a stage breaks no test of the layout. */
const stageName = (id: string) => createT("en")(`level.${id}` as MessageKey);

type Props = Partial<Parameters<typeof LevelPicker>[0]>;
/** The picker in a lobby, which keeps the tab looked at. */
function Picker({ value = "steam-corner", ...over }: Props) {
  const [looking, onLook] = useLookedAt(value);
  return (
    <LevelPicker
      chapters={CHAPTERS}
      value={value}
      onChange={onChange}
      looking={looking}
      onLook={onLook}
      openStages={OPEN}
      ownStars={STARS}
      isHost
      disabled={false}
      {...over}
    />
  );
}
const picker = (over: Props = {}) => <Picker {...over} />;
const options = () => screen.getAllByRole("option").map((o) => o.getAttribute("aria-label"));

beforeEach(() => {
  onChange.mockReset();
  useLanguage.getState().setLang("en");
});

describe("LevelPicker with six chapters of 3, 5, 7, 5, 5 and 5 stages", () => {
  it("opens on the chosen stage's chapter and lists its stages in order", () => {
    render(picker());
    expect(screen.getAllByRole("tab").map((x) => x.getAttribute("aria-label"))).toEqual([
      "1. Starter Kitchen, 6 of 9 stars",
      "2. Night Market, 1 of 15 stars",
      "3. Floating Restaurant, Locked, 0 of 21 stars",
      "4. Busy Street, Locked, 0 of 15 stars",
      "5. Sky Balloons, Locked, 0 of 15 stars",
      "6. Volcano Rim, Locked, 0 of 15 stars",
    ]);
    expect(options()).toEqual([
      `2-1 ${stageName("pho-stall")}, Your best: 1 of 3 stars`,
      `2-2 ${stageName("steam-corner")}, Your best: 0 of 3 stars`,
      `2-3 ${stageName("narrow-alley")}, Locked, Win 2-2 first`,
      `2-4 ${stageName("busy-stalls")}, Locked, Win 2-3 first`,
      `2-5 ${stageName("night-market")}, Locked, Win 2-4 first`,
    ]);
    expect(screen.getByRole("option", { selected: true })).toHaveAttribute(
      "data-testid",
      "lobby-level-steam-corner",
    );
  });

  it("reaches a locked stage with the arrow keys, but does not pick it by key or mouse", async () => {
    render(picker());
    screen.getByTestId("lobby-level-steam-corner").focus();
    await userEvent.keyboard("{ArrowRight}");
    const locked = screen.getByTestId("lobby-level-narrow-alley");
    expect(locked).toHaveFocus();
    expect(locked).toHaveAttribute("aria-disabled", "true");
    expect(locked).toHaveTextContent("Win 2-2 first");
    await userEvent.keyboard("{Enter} ");
    await userEvent.click(locked);
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("lobby-level-pho-stall"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("pho-stall");
  });

  it("turns to another chapter by keyboard, with the stages as the next tab stop", async () => {
    render(picker());
    screen.getByTestId("lobby-chapter-night-market").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getAllByRole("option")).toHaveLength(7);
    expect(screen.getByTestId("lobby-level-twin-decks")).toHaveTextContent("Win 2-5 first");
    await userEvent.tab();
    expect(screen.getByTestId("lobby-level-twin-decks")).toHaveFocus();
  });

  it("follows a newly chosen stage to its chapter, whatever was looked at", async () => {
    const { rerender } = render(picker());
    await userEvent.click(screen.getByTestId("lobby-chapter-floating-restaurant"));
    rerender(picker({ value: "first-grill" }));
    expect(screen.getAllByRole("option")).toHaveLength(3);
    expect(screen.getByRole("option", { selected: true })).toHaveAccessibleName(/^1-1 /);
  });

  it("shows the chosen stage again when the choice goes away and comes back", async () => {
    const { rerender } = render(picker({ value: "first-grill" }));
    await userEvent.click(screen.getByTestId("lobby-chapter-night-market"));
    expect(screen.queryByRole("option", { selected: true })).toBeNull();
    rerender(picker({ value: "frying-corner" }));
    rerender(picker({ value: "first-grill" }));
    expect(screen.getByRole("option", { selected: true })).toHaveAccessibleName(/^1-1 /);
  });

  it("moves the focus of a card that goes away to the chosen one", async () => {
    const { rerender } = render(picker({ isHost: false, disabled: true }));
    screen.getByTestId("lobby-level-steam-corner").focus();
    await userEvent.keyboard("{ArrowRight}");
    rerender(picker({ isHost: false, disabled: true, value: "frying-corner" }));
    expect(screen.getByTestId("lobby-level-frying-corner")).toHaveFocus();
  });

  it("leaves the focus where it is when it was not on a card, or the card stays", async () => {
    const { rerender } = render(picker());
    rerender(picker({ value: "first-grill" }));
    expect(document.body).toHaveFocus();
    const tab = screen.getByTestId("lobby-chapter-starter-kitchen");
    tab.focus();
    rerender(picker({ value: "steam-corner" }));
    expect(tab).toHaveFocus();
    // Focus that was on a card and went elsewhere is not taken back.
    screen.getByTestId("lobby-level-pho-stall").focus();
    tab.focus();
    rerender(picker({ value: "first-grill" }));
    expect(tab).toHaveFocus();
    screen.getByTestId("lobby-level-starter-kitchen").focus();
    rerender(picker({ value: "frying-corner" }));
    expect(screen.getByTestId("lobby-level-starter-kitchen")).toHaveFocus();
  });

  it("puts the picture of its kitchen on the tab that is up, and on no other", async () => {
    render(picker());
    const pictures = () =>
      [...screen.getByRole("tablist").querySelectorAll<HTMLElement>("[data-thumbnail]")].map(
        (picture) => picture.dataset["thumbnail"],
      );
    expect(pictures()).toEqual(["night-market"]);
    await userEvent.click(screen.getByTestId("lobby-chapter-volcano-rim"));
    expect(pictures()).toEqual(["volcano-rim"]);
  });

  it("lets a guest look through the chapters but pick nothing", async () => {
    render(picker({ isHost: false, disabled: true }));
    await userEvent.click(screen.getByTestId("lobby-chapter-starter-kitchen"));
    await userEvent.click(screen.getByTestId("lobby-level-first-grill"));
    expect(onChange).not.toHaveBeenCalled();
    expect(options()[0]).toBe(`1-1 ${stageName("first-grill")}, Your best: 3 of 3 stars`);
  });

  it("shows no stars while the player's own are not known", () => {
    render(picker({ ownStars: null }));
    expect(options()[0]).toBe(`2-1 ${stageName("pho-stall")}`);
    expect(screen.queryByTestId("lobby-stars-pho-stall")).toBeNull();
    expect(screen.getByTestId("lobby-chapter-night-market")).toHaveAccessibleName(
      "2. Night Market",
    );
  });

  it("follows the room when more stages open without a new choice", () => {
    const { rerender } = render(picker());
    expect(screen.getByTestId("lobby-level-narrow-alley")).toHaveAttribute("data-locked", "true");
    rerender(picker({ openStages: [...OPEN, "narrow-alley"] }));
    expect(screen.getByTestId("lobby-level-narrow-alley")).not.toHaveAttribute("aria-disabled");
    expect(screen.getByTestId("lobby-level-busy-stalls")).toHaveTextContent("Win 2-3 first");
  });

  it("locks nothing when every stage is open", async () => {
    render(picker({ openStages: listStages(), ownStars: {} }));
    for (const c of CHAPTERS) {
      await userEvent.click(screen.getByTestId(`lobby-chapter-${c.id}`));
      for (const o of screen.getAllByRole("option")) expect(o).not.toHaveAttribute("aria-disabled");
    }
  });
});

it("shows a stage's number, name and stars, and a lock in the stars' place", () => {
  render(
    picker({
      chapters: undefined,
      value: "first-grill",
      openStages: ["first-grill"],
      ownStars: {},
    }),
  );
  expect(screen.getByTestId("lobby-level-first-grill")).toHaveTextContent(
    `1-1${stageName("first-grill")}`,
  );
  expect(screen.getByTestId("lobby-stars-first-grill")).toHaveAttribute("data-stars", "0");
  const locked = screen.getByTestId("lobby-level-frying-corner");
  expect(locked.querySelector('[data-icon="lock"]')).not.toBeNull();
  expect(screen.queryByTestId("lobby-stars-frying-corner")).toBeNull();
});

it("keeps the test kitchen in a tab of its own, never locked and without a number", async () => {
  render(picker({ others: ["test-kitchen"] }));
  expect(screen.queryByTestId("lobby-level-test-kitchen")).toBeNull();
  await userEvent.click(screen.getByTestId("lobby-chapter-others"));
  expect(options()).toEqual(["Test Kitchen"]);
  await userEvent.click(screen.getByTestId("lobby-level-test-kitchen"));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("test-kitchen");
});

it("keeps 4-1 locked until 3-7 is won", async () => {
  // Every stage of chapters 1 to 3 is open: all but 3-7 are won.
  const open = listStages(CHAPTERS.slice(0, 3));
  render(picker({ value: "floating-restaurant", openStages: open, ownStars: {}, isHost: false }));
  await userEvent.click(screen.getByTestId("lobby-chapter-busy-street"));
  const first = screen.getByTestId("lobby-level-street-corner");
  expect(first).toHaveAttribute("aria-disabled", "true");
  expect(first).toHaveTextContent("Win 3-7 first");
});

it.each(["en", "vi"] as const)(
  "names all six chapters and their new stages in %s",
  async (lang) => {
    useLanguage.getState().setLang(lang);
    render(picker({ value: "first-grill", openStages: listStages(), ownStars: {} }));
    expect(screen.getAllByRole("tab")).toHaveLength(6);
    for (const chapter of CHAPTERS.slice(3)) {
      const tab = screen.getByTestId(`lobby-chapter-${chapter.id}`);
      expect(tab.textContent).not.toContain(chapter.id);
      await userEvent.click(tab);
      for (const id of chapter.stages) {
        expect(screen.getByTestId(`lobby-level-${id}`).textContent).not.toContain(id);
      }
    }
  },
);

it("sets the tabs in two rows of three only when there are more than three chapters", () => {
  const { unmount } = render(picker());
  expect(screen.getByTestId("lobby-chapters").className).toMatch(/rows/);
  unmount();
  render(
    picker({ chapters: CHAPTERS.slice(0, 3), value: "first-grill", others: ["test-kitchen"] }),
  );
  expect(screen.getByTestId("lobby-chapters").className).not.toMatch(/rows/);
});

it("cuts no name: the tabs go in a grid of three, and a stage's name may take two lines", () => {
  const sheet = readFileSync(join(import.meta.dirname, "LevelPicker.module.css"), "utf8");
  expect(sheet).toMatch(
    /\.rows \[role="tablist"\]\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/,
  );
  const name = /^\.name\s*\{([^}]*)\}/m.exec(sheet)?.[1];
  expect(name).toMatch(/white-space:\s*normal/);
  expect(name).not.toMatch(/ellipsis|nowrap/);
});

// jsdom lays nothing out: that all 30 names and their stars stay inside their nodes at 640 x 360, in
// both languages, was measured in a real browser. This keeps the rule that does it.
it("gives the name the node's whole width in a narrow window", () => {
  const sheet = readFileSync(join(import.meta.dirname, "LevelPicker.module.css"), "utf8");
  const narrow = sheet.slice(sheet.indexOf("@media (max-width: 799px)"));
  expect(narrow).toMatch(/\.name\s*\{\s*grid-column:\s*1 \/ -1;/);
  expect(narrow).toMatch(/\[role="option"\]\s*\{\s*height:\s*3\.75rem;/);
});
