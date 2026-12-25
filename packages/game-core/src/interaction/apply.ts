// Applying E (contracts §3.9, §5.4, §5.8): the executor for the rule selectInteractRule picks. Each rule is
// one atomic step made of item-store calls (createItem, moveItem, destroyItem), which check everything
// before writing; the table has already checked that the step is legal, so a throw here is a bug.
// The rule is selected on the state as it is now, so a player later in slot order sees what earlier
// players did in the same tick (§5.4).
import type { GameEvent } from "@kc/shared";
import type { ContainerKind } from "@kc/game-content";
import { homeStack, stackKind, type StationInstance } from "../level";
import type { MatchState, Slot } from "../match";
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

/** The one dish left on a stack becomes an item that stands on the stack station, for the food that goes on it now. */
function lastDishOf(state: MatchState, stack: StationInstance, slot: Slot): Item {
  const kind = stackKind(stack.type);
  if (kind === null || stack.clean !== 1) {
    throw new Error(`resolveInteract: station ${stack.id} (${stack.type}) has no last dish`);
  }
  stack.clean = 0;
  return createItem(state, {
    kind: "container",
    def: kind,
    loc: { kind: "onStation", stationId: stack.id },
    home: stack.id,
    lastHandler: slot,
  });
}

/** Takes a dish off the count of a stack or a rack. Returns its home, the stack a lost dish comes back to. */
function takeDish(state: MatchState, from: StationInstance, dish: ContainerKind): number {
  if (from.type !== "dish-rack") {
    from.clean -= 1;
    return from.id;
  }
  const home = homeStack(state.level, dish);
  if (home === null) throw new Error(`resolveInteract: the level has no stack for a ${dish}`);
  if (dish === "plate") from.rackPlates -= 1;
  else from.rackBowls -= 1;
  return home.id;
}

/** A clean empty plate or bowl in the hands onto a stack or a rack, where it is one more on the count. */
function stackDish(state: MatchState, dish: Item, to: StationInstance): void {
  destroyItem(state, dish.id);
  if (to.type !== "dish-rack") to.clean += 1;
  else if (dish.def === "plate") to.rackPlates += 1;
  else to.rackBowls += 1;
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

/** E for one input: builds the view, selects the rule, applies it atomically, emits events (or interactRejected). */
export function resolveInteract(state: MatchState, slot: Slot, events: GameEvent[]): void {
  const player = playerOf(state, slot);
  if (player === null || !player.present) return;

  const view = buildInteractView(state, slot);
  const rule = selectInteractRule(view);
  const { S, I } = targetOf(state, view);
  const H = heldItem(state, slot);
  const kind = rule.kind;
  const station = () => required(S, "a target station", kind);
  const target = () => required(I, "a target item", kind);
  const held = () => required(H, "a held item", kind);
  /** The dish that food goes into: the one lying there, or the last one of a stack. */
  const dish = () => I ?? lastDishOf(state, station(), slot);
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
      const item = createItem(state, {
        kind: "container",
        def: rule.dish,
        loc: { kind: "held", slot },
        home: takeDish(state, station(), rule.dish),
        lastHandler: slot,
      });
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
      if (stackKind(to.type) !== null || to.type === "dish-rack") {
        stackDish(state, item, to);
      } else {
        handTo(state, item.id, slot, { kind: "onStation", stationId: to.id });
      }
      place(item.id);
      return;
    }
    case "sendBack": {
      const item = held();
      loseToWater(state, item.id); // back at its home as if it had fallen into water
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
      plateIngredient(state, item, dish(), slot);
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
      const into = dish();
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
