import type { InteractRule, PrepKind, Prompt } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import { en } from "../../i18n/en";
import { createTFrom } from "../../i18n/translate";
import { vi as viMessages } from "../../i18n/vi";
import { makeItemSnap } from "../testing/snapshots";
import { PREP_KEYS, PROMPT_KEYS, promptLabel } from "./promptLabel";
import { viewWith } from "./testing";

const tEn = createTFrom(en, "en");
const tVi = createTFrom(viMessages, "vi");

function prompt(over: Partial<Prompt>): Prompt {
  return { target: null, interact: { kind: "putDown" }, prep: null, subject: null, ...over };
}

/** Renders a label's E text the way the prompt does. */
function eText(lang: "en" | "vi", p: Prompt, view = viewWith(["crate"], [])): string | null {
  const t = lang === "en" ? tEn : tVi;
  const label = promptLabel(t, p, view, 0);
  return label.eKey === null ? null : t(label.eKey, label.eParams);
}

const crate = { kind: "station", stationId: 1 } as const;

describe("promptLabel", () => {
  it("names the crate's ingredient raw: Take Pork / Lấy Thịt heo", () => {
    const p = prompt({ target: crate, interact: { kind: "takeFromCrate" }, subject: "pork" });
    expect(eText("en", p)).toBe("Take Pork");
    expect(eText("vi", p)).toBe("Lấy Thịt heo");
  });

  it("hides E for a reject", () => {
    const p = prompt({ target: crate, interact: { kind: "reject", reason: "occupied" } });
    const label = promptLabel(tEn, p, viewWith(["crate"], []), 0);
    expect(label.eKey).toBeNull();
    expect(label.spaceKey).toBeNull();
  });

  it("says Empty it for trashing cookware or a container, Throw away otherwise", () => {
    const at = { kind: "station", stationId: 1 } as const;
    for (const def of ["pan", "pot", "steamer", "plate", "bowl"]) {
      const p = prompt({ target: at, interact: { kind: "trash" }, subject: def });
      expect(promptLabel(tEn, p, viewWith(["trash"], []), 0).eKey, def).toBe("prompt.empty");
    }
    const p = prompt({ target: at, interact: { kind: "trash" }, subject: "pork" });
    expect(promptLabel(tEn, p, viewWith(["trash"], []), 0).eKey).toBe("prompt.trash");
  });

  it("says that the extinguisher at the trash is sent back, not put down", () => {
    const p = prompt({ target: crate, interact: { kind: "sendBack" }, subject: "extinguisher" });
    expect(eText("en", p)).toBe("Send back");
    expect(eText("vi", p)).toBe("Cất về chỗ cũ");
  });

  it("gives the Space key for a prep kind", () => {
    const p = prompt({ target: crate, interact: { kind: "putDown" }, prep: "chop" });
    expect(promptLabel(tEn, p, viewWith(["board"], []), 0).spaceKey).toBe("prompt.chop");
    expect(promptLabel(tEn, prompt({}), viewWith(["board"], []), 0).spaceKey).toBeNull();
  });

  it("names the dish a rack gives, and the last dish of a stack like one on a counter", () => {
    const take = prompt({
      target: crate,
      interact: { kind: "takeClean", dish: "bowl" },
      subject: "bowl",
    });
    expect(eText("en", take, viewWith(["dish-rack"], []))).toBe("Take a Bowl");
    expect(eText("vi", take, viewWith(["dish-rack"], []))).toBe("Lấy một Tô");
    const pick = prompt({ target: crate, interact: { kind: "pickUp" }, subject: "plate" });
    const plate = [makeItemSnap(5, { t: "station", id: 1 }, { def: "plate" })];
    for (const lang of ["en", "vi"] as const) {
      expect(eText(lang, pick, viewWith(["plate-stack"], plate))).toBe(
        eText(lang, pick, viewWith(["counter"], plate)),
      );
    }
  });

  it("names the target item in its state (pick up chopped pork from a board)", () => {
    const view = viewWith(
      ["board"],
      [makeItemSnap(1, { t: "station", id: 1 }, { def: "pork", state: "chopped" })],
    );
    const p = prompt({ target: { kind: "station", stationId: 1 }, interact: { kind: "pickUp" } });
    p.subject = "pork";
    expect(eText("en", p, view)).toBe("Pick up Chopped Pork");
  });

  it("names a floor item target in its state", () => {
    const view = viewWith(
      ["counter"],
      [makeItemSnap(7, { t: "floor", x: 350, y: 450 }, { def: "egg", state: "chopped" })],
    );
    const p = prompt({
      target: { kind: "floorItem", itemId: 7 },
      interact: { kind: "pickUp" },
      subject: "egg",
    });
    expect(eText("en", p, view)).toBe("Pick up Chopped Egg");
  });

  it("names the held item in its state for the held-item rules (add chopped pork)", () => {
    const view = viewWith(
      ["stove"],
      [
        makeItemSnap(1, { t: "station", id: 1 }, { def: "pan" }),
        makeItemSnap(2, { t: "held", slot: 0 }, { def: "pork", state: "chopped" }),
      ],
    );
    const p = prompt({
      target: { kind: "station", stationId: 1 },
      interact: { kind: "addToCookware" },
      subject: "pork",
    });
    expect(eText("en", p, view)).toBe("Add Chopped Pork");
    expect(eText("vi", p, view)).toBe(
      `Cho ${tVi("item.withState", { state: tVi("stateAdj.chopped"), name: tVi("ingredient.pork") })} vào`,
    );
  });

  it("says the same for bread and filling, whichever is in the hand", () => {
    for (const kind of ["addToBread", "fillBread"] as const) {
      const p = prompt({ target: crate, interact: { kind }, subject: "pork" });
      expect(eText("en", p)).toBe("Add to the bread");
      expect(eText("vi", p)).toBe("Kẹp vào bánh mì");
    }
  });

  it("names bread with fillings as filled wherever it is the item: in the hand, on a station, on the floor", () => {
    const cooked = { def: "bread", state: "cooked", method: "grill" } as const;
    const pork = { def: "pork", state: "cooked", method: "grill" } as const;
    const floor = { kind: "floorItem", itemId: 1 } as const;
    const text = (
      kind: "pickUp" | "scoopIngredient" | "addToContainer",
      { state = "cooked", filled = true }: { state?: "cooked" | "burnt"; filled?: boolean } = {},
    ): string[] => {
      const p = prompt({
        target: kind === "pickUp" ? floor : crate,
        interact: { kind },
        subject: "bread",
      });
      const loc =
        kind === "addToContainer"
          ? ({ t: "held", slot: 0 } as const)
          : kind === "pickUp"
            ? ({ t: "floor", x: 350, y: 450 } as const)
            : ({ t: "station", id: 1 } as const);
      const view = viewWith(
        ["counter"],
        [
          makeItemSnap(1, loc, { ...cooked, state }),
          ...(filled ? [makeItemSnap(2, { t: "in", item: 1, index: 0 }, { ...pork, state })] : []),
        ],
      );
      return [eText("en", p, view) ?? "", eText("vi", p, view) ?? ""];
    };
    expect(text("pickUp")).toEqual(["Pick up Filled Baguette", "Cầm Bánh mì kẹp"]);
    for (const kind of ["scoopIngredient", "addToContainer"] as const) {
      const [enText, viText] = text(kind);
      expect(enText, kind).toContain("Filled Baguette");
      expect(viText, kind).toContain("Bánh mì kẹp");
    }
    expect(text("pickUp", { state: "burnt" })).toEqual([
      "Pick up Burnt Filled Baguette",
      "Cầm Bánh mì kẹp cháy",
    ]);
    expect(text("pickUp", { filled: false })[0]).toBe("Pick up Cooked Baguette");
  });

  it("names equipment by its catalogue name (take a plate, scoop from the pan)", () => {
    const stack = prompt({
      target: crate,
      interact: { kind: "takeClean", dish: "plate" },
      subject: "plate",
    });
    expect(eText("en", stack)).toBe("Take a Plate");
    const view = viewWith(["stove"], [makeItemSnap(1, { t: "station", id: 1 }, { def: "pan" })]);
    const pour = prompt({
      target: { kind: "station", stationId: 1 },
      interact: { kind: "pourFromCookware" },
      subject: "pan",
    });
    expect(eText("en", pour, view)).toBe("Scoop from Pan");
  });

  it("has a label in both languages for every interact rule kind and every prep kind", () => {
    const kinds = Object.keys(PROMPT_KEYS) as Exclude<InteractRule["kind"], "reject">[];
    expect(kinds.sort()).toEqual(
      [
        "takeFromCrate",
        "pickUp",
        "takeClean",
        "takeDirty",
        "loadSink",
        "putDown",
        "sendBack",
        "addToCookware",
        "addToContainer",
        "scoopIngredient",
        "addToBread",
        "fillBread",
        "pourIntoContainer",
        "pourFromCookware",
        "serve",
        "trash",
      ].sort(),
    );
    const keys = [...Object.values(PROMPT_KEYS), ...Object.values(PREP_KEYS), "prompt.empty"];
    for (const key of keys) {
      expect(tEn.has(key), `en ${key}`).toBe(true);
      expect(tVi.has(key), `vi ${key}`).toBe(true);
    }
    expect(Object.keys(PREP_KEYS).sort()).toEqual(
      (["chop", "wash", "spray"] satisfies PrepKind[]).sort(),
    );
  });
});
