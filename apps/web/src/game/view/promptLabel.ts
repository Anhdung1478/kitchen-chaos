// The words of the action prompt ("E: Take Pork", "Space: Chop"). What E and Space do is
// game-core's promptFor (the server's own rules table on snapshot data); this file only names it.
import type { InteractRule, PrepKind, Prompt } from "@kc/game-core";
import { itemKindOf } from "@kc/game-content";
import { itemLabel } from "../../i18n/labels";
import type { MessageKey, Params, T } from "../../i18n/types";
import type { EntityView, ItemView } from "../entityView";

export interface PromptLabel {
  /** null: nothing to show for E (a reject). */
  eKey: MessageKey | null;
  eParams: Params;
  spaceKey: MessageKey | null;
}

type ActionKind = Exclude<InteractRule["kind"], "reject">;

/** The catalogue key of every rule kind (a new kind without a label fails the typecheck). */
export const PROMPT_KEYS: Readonly<Record<ActionKind, MessageKey>> = {
  takeFromCrate: "prompt.takeFromCrate",
  pickUp: "prompt.pickUp",
  takeClean: "prompt.takeClean",
  takeDirty: "prompt.takeDirty",
  loadSink: "prompt.loadSink",
  putDown: "prompt.putDown",
  sendBack: "prompt.sendBack",
  addToCookware: "prompt.addToCookware",
  addToContainer: "prompt.addToContainer",
  scoopIngredient: "prompt.scoopIngredient",
  addToBread: "prompt.addToBread",
  fillBread: "prompt.addToBread",
  pourIntoContainer: "prompt.pourIntoContainer",
  pourFromCookware: "prompt.pourFromCookware",
  serve: "prompt.serve",
  trash: "prompt.trash",
  drop: "prompt.drop",
};

export const PREP_KEYS: Readonly<Record<PrepKind, MessageKey>> = {
  chop: "prompt.chop",
  wash: "prompt.wash",
  spray: "prompt.spray",
};

const NO_PARAMS: Params = Object.freeze({});

function holdsThings(def: string): boolean {
  try {
    const kind = itemKindOf(def);
    return kind === "cookware" || kind === "container";
  } catch {
    return false;
  }
}

/** The item the label names: the target's item for the rules about it, the held one otherwise. */
function itemOf(p: Prompt, view: EntityView, slot: number): ItemView | null {
  switch (p.interact.kind) {
    case "pickUp":
    case "scoopIngredient":
    case "fillBread":
    case "pourFromCookware": {
      const t = p.target;
      if (t === null) return null;
      return t.kind === "station"
        ? view.onStation(t.stationId)
        : (view.items.get(t.itemId) ?? null);
    }
    case "putDown":
    case "sendBack":
    case "drop":
    case "addToCookware":
    case "addToContainer":
    case "addToBread":
    case "pourIntoContainer":
    case "trash":
    case "serve":
      return view.heldBy(slot);
    default:
      return null; // a crate (raw), a clean stack, the dirty dishes: the bare name
  }
}

/** The item in its state; bread with fillings is one thing with a name of its own. */
function nameOf(t: T, item: ItemView, view: EntityView): string {
  if (holdsThings(item.def) || view.contentsOf(item.id).length === 0) {
    return itemLabel(t, item.def, item.state, item.method);
  }
  const name = t("item.filledBread");
  return item.state === "burnt" ? t("item.withState", { state: t("stateAdj.burnt"), name }) : name;
}

/** Keys and parameters of the prompt `p` for the chef in `slot`. Pure. */
export function promptLabel(t: T, p: Prompt, view: EntityView, slot: number): PromptLabel {
  const spaceKey = p.prep === null ? null : PREP_KEYS[p.prep];
  const kind = p.interact.kind;
  if (kind === "reject") return { eKey: null, eParams: NO_PARAMS, spaceKey };
  const subject = p.subject;
  const eKey =
    kind === "trash" && subject !== null && holdsThings(subject)
      ? "prompt.empty"
      : PROMPT_KEYS[kind];
  if (subject === null) return { eKey, eParams: NO_PARAMS, spaceKey };
  const item = itemOf(p, view, slot);
  const same = item !== null && item.def === subject;
  return {
    eKey,
    eParams: {
      item: same ? nameOf(t, item, view) : itemLabel(t, subject),
    },
    spaceKey,
  };
}
