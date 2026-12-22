// Applying E (contracts §3.9, §5.4, §5.8): the executor for the rule selectInteractRule picks. Each rule is
// one atomic step made of item-store calls (createItem, moveItem, destroyItem), which check everything
// before writing; the table has already checked that the step is legal, so a throw here is a bug.
// The rule is selected on the state as it is now, so a player later in slot order sees what earlier
// players did in the same tick (§5.4).
import type { GameEvent } from "@kc/shared";
import { TICK_RATE } from "@kc/shared";
import type { StationInstance } from "../level";
import type { MatchState, PlayerState, Slot } from "../match";
import {
  createItem,
  destroyItem,
  getItem,
  heldItem,
  loseToWater,
  moveItem,
  playerOf,
  stationItem,
  stationOf,
  type Item,
  type ItemLocation,
} from "../items";
import { tryServe } from "../orders";
import { selectInteractRule } from "./rules";
import { buildInteractView } from "./view";
import type { InteractRule, InteractView } from "./types";

/**
 * For this long after an item was taken, E does not put it back on a stack or a burning stove: two quick presses on
 * a stack still leave the chef with a plate.
 */
const SECOND_PRESS_TICKS = TICK_RATE / 2;

/** Moves an ingredient into cookware, sets lastHandler = slot, and sets the cookware's burnTicks = 0 if the ingredient is not cooked (§5.5). Caller has checked cookwareRejects. */
export function addIngredientToCookware(
  state: MatchState,
  ingredientId: number,
  cookwareId: number,
  slot: Slot,
): void {
  const ingredient = getItem(state, ingredientId);
  const cookware = getItem(state, cookwareId);
  moveItem(state, ingredientId, { kind: "inContainer", containerId: cookwareId });
  ingredient.lastHandler = slot;
  if (ingredient.state !== "cooked") cookware.burnTicks = 0;
}

/** Moves `itemId` to `to` and records `slot` as its last handler. */
function handTo(state: MatchState, itemId: number, slot: Slot, to: ItemLocation): void {
  moveItem(state, itemId, to);
  getItem(state, itemId).lastHandler = slot;
}

/** Moves every content of `from`, in order, into `into`; the vessel's burn timer restarts (§5.5). */
function pourAll(state: MatchState, from: Item, into: Item, slot: Slot): void {
  for (const id of [...from.contents]) {
    handTo(state, id, slot, { kind: "inContainer", containerId: into.id });
  }
  from.burnTicks = 0;
}

/**
 * An ingredient onto a plate or bowl. Bread brings its fillings: they become direct contents of the container, before
 * the bread, so that no moment has an item with contents inside another. The rule has checked that all of them fit.
 */
function plateIngredient(state: MatchState, item: Item, into: Item, slot: Slot): void {
  for (const id of [...item.contents, item.id]) {
    handTo(state, id, slot, { kind: "inContainer", containerId: into.id });
  }
}

/** An ingredient, or everything in cookware, into bread. Returns the item of the place event. */
function putIntoBread(state: MatchState, from: Item, bread: Item, slot: Slot): number {
  if (from.kind === "cookware") {
    pourAll(state, from, bread, slot);
    return bread.id;
  }
  handTo(state, from.id, slot, { kind: "inContainer", containerId: bread.id });
  return from.id;
}

/** What the view's target refers to in the state: the station S (or null) and the item I (or null). */
function targetOf(
  state: MatchState,
  view: InteractView,
): { S: StationInstance | null; I: Item | null } {
  const t = view.target;
  if (t === null) return { S: null, I: null };
  if (t.kind === "floorItem") return { S: null, I: getItem(state, t.item.id) };
  return { S: stationOf(state, t.station.id), I: stationItem(state, t.station.id) };
}

function required<T>(value: T | null, what: string, rule: InteractRule["kind"]): T {
  if (value === null) throw new Error(`resolveInteract: ${rule} needs ${what}`);
  return value;
}

/** The rule, or a reject when it would undo what the same chef took less than SECOND_PRESS_TICKS ago (see there). */
function refuseSecondPress(
  state: MatchState,
  player: PlayerState,
  view: InteractView,
  rule: InteractRule,
): InteractRule {
  const took = player.tookAtTick;
  if (rule.kind !== "putDown" || view.target?.kind !== "station") return rule;
  if (took === null || state.tick - took >= SECOND_PRESS_TICKS) return rule;
  const { type, onFire } = view.target.station;
  if (type === "plate-stack" || type === "bowl-stack") {
    return { kind: "reject", reason: "not_accepted" };
  }
  return onFire ? { kind: "reject", reason: "on_fire" } : rule;
}

/** E for one input: builds the view, selects the rule, applies it atomically, emits events (or interactRejected). */
export function resolveInteract(state: MatchState, slot: Slot, events: GameEvent[]): void {
  const player = playerOf(state, slot);
  if (player === null || !player.present) return;

  const view = buildInteractView(state, slot);
  const rule = refuseSecondPress(state, player, view, selectInteractRule(view));
  const { S, I } = targetOf(state, view);
  const H = heldItem(state, slot);
  const kind = rule.kind;
  const station = () => required(S, "a target station", kind);
  const target = () => required(I, "a target item", kind);
  const held = () => required(H, "a held item", kind);
  const pickup = (itemId: number) => events.push({ e: "pickup", slot, itemId });
  const place = (itemId: number) => events.push({ e: "place", slot, itemId });

  switch (rule.kind) {
    case "takeFromCrate": {
      const crate = station();
      const def = required(crate.crateIngredient, "a crate ingredient", kind);
      const item = createItem(state, {
        kind: "ingredient",
        def,
        state: "raw",
        loc: { kind: "held", slot },
        lastHandler: slot,
      });
      pickup(item.id);
      return;
    }
    case "pickUp": {
      const item = target();
      handTo(state, item.id, slot, { kind: "held", slot });
      player.tookAtTick = state.tick;
      pickup(item.id);
      return;
    }
    case "takeClean": {
      const stack = station();
      const item = createItem(state, {
        kind: "container",
        def: stack.type === "bowl-stack" ? "bowl" : "plate",
        loc: { kind: "held", slot },
        home: stack.id,
        lastHandler: slot,
      });
      stack.clean -= 1;
      player.tookAtTick = state.tick;
      pickup(item.id);
      return;
    }
    case "takeDirty": {
      const ret = station();
      let stack = H;
      if (stack === null) {
        stack = createItem(state, {
          kind: "dirty-stack",
          def: "dirty-stack",
          dirty: { plates: ret.dirtyPlates, bowls: ret.dirtyBowls },
          home: ret.id,
          loc: { kind: "held", slot },
          lastHandler: slot,
        });
      } else {
        // Merge into the held stack (O-9).
        const dirty = required(stack.dirty, "dirty counts on the held stack", kind);
        dirty.plates += ret.dirtyPlates;
        dirty.bowls += ret.dirtyBowls;
        stack.lastHandler = slot;
      }
      ret.dirtyPlates = 0;
      ret.dirtyBowls = 0;
      pickup(stack.id);
      return;
    }
    case "loadSink": {
      const sink = station();
      const stack = held();
      const dirty = required(stack.dirty, "dirty counts on the held stack", kind);
      destroyItem(state, stack.id);
      sink.dirtyPlates += dirty.plates;
      sink.dirtyBowls += dirty.bowls;
      place(stack.id);
      return;
    }
    case "putDown": {
      const item = held();
      const to = station();
      if (to.type === "plate-stack" || to.type === "bowl-stack") {
        destroyItem(state, item.id);
        to.clean += 1;
      } else if (to.type === "trash") {
        loseToWater(state, item.id); // the extinguisher: back at its home as if it had fallen into water
      } else {
        handTo(state, item.id, slot, { kind: "onStation", stationId: to.id });
      }
      place(item.id);
      return;
    }
    case "drop": {
      const item = held();
      const tile = required(view.dropTile, "a drop tile", kind);
      handTo(state, item.id, slot, { kind: "onFloor", tx: tile.x, ty: tile.y });
      place(item.id);
      return;
    }
    case "addToCookware": {
      const item = held();
      addIngredientToCookware(state, item.id, target().id, slot);
      place(item.id);
      return;
    }
    case "addToContainer": {
      const item = held();
      plateIngredient(state, item, target(), slot);
      place(item.id);
      return;
    }
    case "addToBread":
      place(putIntoBread(state, held(), target(), slot));
      return;
    case "fillBread":
      place(putIntoBread(state, target(), held(), slot));
      return;
    case "scoopIngredient": {
      const item = target();
      plateIngredient(state, item, held(), slot);
      place(item.id);
      return;
    }
    case "pourIntoContainer": {
      const into = target();
      pourAll(state, held(), into, slot);
      place(into.id);
      return;
    }
    case "pourFromCookware": {
      const into = held();
      pourAll(state, target(), into, slot);
      place(into.id);
      return;
    }
    case "serve":
      tryServe(state, slot, held().id, events);
      return;
    case "trash": {
      const item = held();
      if (item.kind === "ingredient") {
        destroyItem(state, item.id);
      } else {
        for (const id of [...item.contents]) destroyItem(state, id);
        if (item.kind === "cookware") item.burnTicks = 0;
      }
      events.push({ e: "trash", slot, itemId: item.id });
      return;
    }
    case "reject":
      events.push({ e: "interactRejected", slot, reason: rule.reason });
      return;
  }
}
