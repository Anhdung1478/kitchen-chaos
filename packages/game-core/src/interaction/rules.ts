// The E rules table (contracts §5.4) and the Space selection. Pure: reads only the view and content.
// Each table row is one entry below, in the table's order, labelled with its row number. A row returns
// null when its condition does not hold, so the next row is tried; the first row that returns wins.
import type { ContainerKind } from "@kc/game-content";
import { TICK_RATE } from "@kc/shared";
import { content } from "../content";
import { stackKind } from "../level";
import { canChop, canGrill, cookwareRejects } from "../processing";
import {
  componentOf,
  isBread,
  isValidPartial,
  MAX_FILLINGS,
  takesFillings,
  type Component,
} from "../recipes";
import type {
  InteractRule,
  InteractView,
  ItemView,
  PrepKind,
  RejectReason,
  StationView,
} from "./types";

/**
 * For this long after a chef took an item, it does not go back on a stack or a burning stove: two quick presses on a
 * stack still leave the chef with a plate.
 */
export const SECOND_PRESS_TICKS = TICK_RATE / 2;

/** The table's terms: H held item, S target station (null for a floor item or no target), I item on S or the floor item. */
interface Terms {
  view: InteractView;
  S: StationView | null;
  I: ItemView | null;
}
type Row<H> = (t: Terms, H: H) => InteractRule | null;

const rule = (kind: Exclude<InteractRule["kind"], "reject" | "takeClean">): InteractRule => ({
  kind,
});
const reject = (reason: RejectReason): InteractRule => ({ kind: "reject", reason });

function stationOf(view: InteractView): StationView | null {
  return view.target?.kind === "station" ? view.target.station : null;
}

function termsOf(view: InteractView): Terms {
  const S = stationOf(view);
  const floorItem = view.target?.kind === "floorItem" ? view.target.item : null;
  return { view, S, I: S !== null ? S.item : floorItem };
}

/** isValidPartial over `items` in a container of that kind; any non-ingredient makes it invalid. */
function isPartial(
  kind: ContainerKind,
  items: readonly ItemView[],
  menu: InteractView["menu"],
): boolean {
  const components: Component[] = [];
  for (const item of items) {
    const c = componentOf(item);
    if (c === null) return false;
    components.push(c);
  }
  return isValidPartial(components, kind, menu);
}

/** isPartial over the container's contents plus `added`. */
function isPartialWith(
  container: ItemView,
  added: readonly ItemView[],
  menu: InteractView["menu"],
): boolean {
  // A container item's def is a ContainerKind (§3.6).
  return isPartial(container.def as ContainerKind, [...container.contents, ...added], menu);
}

/** The contents of cookware can be poured: all cooked; else burnt if any is burnt, else not_cooked. */
function pourProblem(cookware: ItemView): RejectReason | null {
  if (cookware.contents.every((c) => c.state === "cooked")) return null;
  return cookware.contents.some((c) => c.state === "burnt") ? "burnt" : "not_cooked";
}

/**
 * addToContainer and scoopIngredient: the moving ingredient is not burnt, then the partial check. Bread moves with
 * its fillings, all of them or nothing (the fillings of burnt bread are burnt too).
 */
function placeIngredient(
  container: ItemView,
  ingredient: ItemView,
  menu: InteractView["menu"],
  ok: InteractRule,
): InteractRule {
  if (ingredient.state === "burnt") return reject("burnt");
  if (!isPartialWith(container, [ingredient, ...ingredient.contents], menu)) {
    return reject("not_in_recipe");
  }
  return ok;
}

/** Both pours: every poured content is cooked, then the partial check. */
function pour(
  container: ItemView,
  cookware: ItemView,
  menu: InteractView["menu"],
  ok: InteractRule,
): InteractRule {
  const problem = pourProblem(cookware);
  if (problem !== null) return reject(problem);
  if (!isPartialWith(container, cookware.contents, menu)) return reject("not_in_recipe");
  return ok;
}

/**
 * addToBread and fillBread: what `from` gives (itself, or everything in it when it is cookware) goes between the
 * halves of `bread`. The checks of a plate, on a plate: the bread with everything in it is part of a dish of the
 * menu. Also at most MAX_FILLINGS, each once, whatever the menu says.
 */
function intoBread(
  bread: ItemView,
  from: ItemView,
  menu: InteractView["menu"],
  ok: InteractRule,
): InteractRule {
  const poured = from.kind === "cookware";
  const problem = poured ? pourProblem(from) : from.state === "burnt" ? "burnt" : null;
  if (problem !== null) return reject(problem);
  const fillings = [...bread.contents, ...(poured ? from.contents : [from])];
  if (fillings.length > MAX_FILLINGS) return reject("full");
  const each = new Set(fillings.map((f) => f.def));
  if (each.size < fillings.length || !isPartial("plate", [bread, ...fillings], menu)) {
    return reject("not_in_recipe");
  }
  return ok;
}

/** A clean dish of a stack as an item: it is none yet, so it has no id. */
function emptyDish(def: ContainerKind): ItemView {
  return { id: 0, kind: "container", def, state: null, method: null, contents: [] };
}

/** What can go into bread: an ingredient that is no bread itself, or cookware with contents. */
function givesFilling(item: ItemView): boolean {
  return item.kind === "ingredient"
    ? !isBread(item)
    : item.kind === "cookware" && item.contents.length > 0;
}

/** Row 9's board and grill: putDown if H is an ingredient the station can process. */
function processingStation(H: ItemView, accepts: (item: ItemView) => boolean): InteractRule {
  if (H.kind !== "ingredient") return reject("not_accepted");
  return accepts(H) ? rule("putDown") : reject("cannot_process");
}

// ---- H empty ---------------------------------------------------------------------------------

const EMPTY_HANDS: readonly Row<null>[] = [
  // 1. S burning: if I exists, pickUp; else reject on_fire.
  ({ S, I }) => (S?.onFire === true ? (I !== null ? rule("pickUp") : reject("on_fire")) : null),
  // 2. S is a crate: if I exists, pickUp; else takeFromCrate (O-7). A crate without an ingredient
  //    is not a valid station, so it gives nothing (row 6).
  ({ S, I }) =>
    S?.type === "crate"
      ? I !== null
        ? rule("pickUp")
        : S.crateIngredient !== null
          ? rule("takeFromCrate")
          : null
      : null,
  // 3. I exists → pickUp.
  ({ I }) => (I !== null ? rule("pickUp") : null),
  // 4. S is a plate/bowl stack or a dish rack: takeClean if it has a dish to give, else reject nothing_to_take.
  ({ S }) =>
    S !== null && (stackKind(S.type) !== null || S.type === "dish-rack")
      ? S.gives !== null
        ? { kind: "takeClean", dish: S.gives }
        : reject("nothing_to_take")
      : null,
  // 5. S is a dirty-return: takeDirty if count > 0, else reject nothing_to_take.
  ({ S }) =>
    S?.type === "dirty-return"
      ? S.count > 0
        ? rule("takeDirty")
        : reject("nothing_to_take")
      : null,
];
// 6. T null → reject no_target. Otherwise → reject nothing_to_take.
const EMPTY_HANDS_OTHERWISE = ({ view }: Terms): InteractRule =>
  reject(view.target === null ? "no_target" : "nothing_to_take");

// ---- H held ----------------------------------------------------------------------------------

const HELD: readonly Row<ItemView>[] = [
  // 7. S burning: an empty stove takes empty cookware, not just taken → putDown; else reject on_fire. There is a stove for
  //    each piece of cookware, so a chef in a full kitchen can always free the hands for the extinguisher.
  ({ view, S, I }, H) => {
    if (S?.onFire !== true) return null;
    const emptyCookware = H.kind === "cookware" && H.contents.length === 0 && !view.justTook;
    return S.type === "stove" && I === null && emptyCookware ? rule("putDown") : reject("on_fire");
  },
  // 8. H is a dirty stack: S sink → loadSink; S dirty-return with count > 0 → takeDirty (merge, O-9).
  ({ S }, H) => {
    if (H.kind !== "dirty-stack") return null;
    if (S?.type === "sink") return rule("loadSink");
    if (S?.type === "dirty-return" && S.count > 0) return rule("takeDirty");
    return null;
  },
  // 9. S is the stack of H, an empty plate or bowl, not just taken → putDown (back on the stack), but not while the
  //    last dish of the stack stands there with food on it; or S is a dish rack → putDown, always. So a chef in a
  //    full kitchen can always free the hands.
  ({ view, S, I }, H) => {
    if (S === null || I !== null || H.kind !== "container") return null;
    if (H.contents.length > 0 || view.justTook) return null;
    return stackKind(S.type) === H.def || S.type === "dish-rack" ? rule("putDown") : null;
  },
  //    S is a stack with exactly one dish → addToContainer and pourIntoContainer of row 10, as if that dish lay there.
  //    Never a dish on a rack.
  ({ view, S, I }, H) => {
    const kind = S === null ? null : stackKind(S.type);
    if (kind === null || I !== null || S?.count !== 1) return null;
    const dish = emptyDish(kind);
    if (H.kind === "ingredient") return placeIngredient(dish, H, view.menu, rule("addToContainer"));
    if (H.kind === "cookware" && H.contents.length > 0) {
      return pour(dish, H, view.menu, rule("pourIntoContainer"));
    }
    return null;
  },
  //    S holds items and is empty.
  ({ S, I }, H) => {
    if (S === null || I !== null || !content().stationTypes[S.type].holdsItem) return null;
    switch (S.type) {
      // counter or crate → putDown
      case "counter":
      case "crate":
        return rule("putDown");
      // board → putDown if H is an ingredient and canChop, else cannot_process (non-ingredient: not_accepted)
      case "board":
        return processingStation(H, canChop);
      // grill → putDown if H is an ingredient and canGrill, else as above
      case "grill":
        return processingStation(H, canGrill);
      // stove → putDown if H is cookware, else not_accepted
      case "stove":
        return H.kind === "cookware" ? rule("putDown") : reject("not_accepted");
      default:
        return null;
    }
  },
  // 10. I exists.
  ({ view, S, I }, H) => {
    if (I === null) return null;
    // I grilled bread, not on a grill, H an ingredient (no bread) or cookware with contents → addToBread:
    // H not burnt, its contents cooked; at most 3 fillings (full); the bread with all of them is a valid
    // partial on a plate (not_in_recipe)
    if (takesFillings(I) && S?.type !== "grill" && givesFilling(H)) {
      return intoBread(I, H, view.menu, rule("addToBread"));
    }
    // H grilled bread, I an ingredient (no bread) or cookware with contents → fillBread, same checks
    if (takesFillings(H) && givesFilling(I)) {
      return intoBread(H, I, view.menu, rule("fillBread"));
    }
    // H ingredient, I cookware → addToCookware unless cookwareRejects
    if (H.kind === "ingredient" && I.kind === "cookware") {
      const reason = cookwareRejects(I, I.contents, H);
      return reason === null ? rule("addToCookware") : reject(reason);
    }
    // H ingredient, I container → addToContainer if H not burnt (burnt) and valid partial (not_in_recipe);
    // bread counts and moves with its fillings, all or nothing
    if (H.kind === "ingredient" && I.kind === "container") {
      return placeIngredient(I, H, view.menu, rule("addToContainer"));
    }
    // H cookware with contents, I container → pourIntoContainer (cooked, then valid partial)
    if (H.kind === "cookware" && H.contents.length > 0 && I.kind === "container") {
      return pour(I, H, view.menu, rule("pourIntoContainer"));
    }
    // H container, I cookware with contents → pourFromCookware, same checks
    if (H.kind === "container" && I.kind === "cookware" && I.contents.length > 0) {
      return pour(H, I, view.menu, rule("pourFromCookware"));
    }
    // H container, I ingredient → scoopIngredient, same checks as addToContainer (O-11)
    if (H.kind === "container" && I.kind === "ingredient") {
      return placeIngredient(H, I, view.menu, rule("scoopIngredient"));
    }
    // otherwise → reject occupied
    return reject("occupied");
  },
  // 11. S serving-window: H is a container with contents → serve; else reject nothing_to_serve.
  ({ S }, H) =>
    S?.type === "serving-window"
      ? H.kind === "container" && H.contents.length > 0
        ? rule("serve")
        : reject("nothing_to_serve")
      : null,
  // 12. S trash: H ingredient → trash; H container or cookware with contents → trash; H the
  //     extinguisher → sendBack (it goes back to its home); else nothing_to_trash.
  ({ S }, H) => {
    if (S?.type !== "trash") return null;
    if (H.kind === "ingredient") return rule("trash");
    if (H.kind === "extinguisher") return rule("sendBack");
    if ((H.kind === "container" || H.kind === "cookware") && H.contents.length > 0) {
      return rule("trash");
    }
    return reject("nothing_to_trash");
  },
  // 13. T null → reject no_target: the item stays in the hands, nothing is ever put on the floor.
  ({ view }) => (view.target === null ? reject("no_target") : null),
];
// 14. Otherwise → reject not_accepted.
const HELD_OTHERWISE = (): InteractRule => reject("not_accepted");

function firstMatch<H>(
  rows: readonly Row<H>[],
  otherwise: (t: Terms) => InteractRule,
  t: Terms,
  H: H,
): InteractRule {
  for (const row of rows) {
    const r = row(t, H);
    if (r !== null) return r;
  }
  return otherwise(t);
}

/** The precedence table of §5.4. Pure: reads only the view and content. */
export function selectInteractRule(view: InteractView): InteractRule {
  const t = termsOf(view);
  return view.held === null
    ? firstMatch(EMPTY_HANDS, EMPTY_HANDS_OTHERWISE, t, null)
    : firstMatch(HELD, HELD_OTHERWISE, t, view.held);
}

/**
 * Space: "spray" if holding the extinguisher AND fireTargetId !== null (G2: the prompt shows "Space: Spray" only when
 * facing a fire); "chop"/"wash" with empty hands at a board/sink that has work; else null.
 * resolvePrep still sets activity.spraying whenever Space is held with the extinguisher (§5.4).
 */
export function selectPrepKind(view: InteractView, fireTargetId: number | null): PrepKind | null {
  const H = view.held;
  if (H !== null) return H.kind === "extinguisher" && fireTargetId !== null ? "spray" : null;
  const S = stationOf(view);
  if (S?.type === "board" && !S.onFire && S.item !== null && canChop(S.item)) return "chop";
  if (S?.type === "sink" && S.count > 0) return "wash";
  return null;
}
