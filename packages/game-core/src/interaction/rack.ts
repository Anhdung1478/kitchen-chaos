// Which dish a chef gets from a dish rack (contracts §5.4). The rack holds washed plates and washed bowls
// at once, and one key press takes one dish: the one that the oldest order without a dish needs. Server and
// client count from the same things, so that the prompt names the dish the key gives.
import type { ContainerKind, RecipeDef } from "@kc/game-content";

/** What decides between two kinds of dish on a rack. */
export interface DishNeeds {
  /** What each open order is served on, the oldest order first. */
  ordered: readonly ContainerKind[];
  /** Dishes that are not dirty and not on a rack: clean on a stack, in someone's hands or lying about. */
  about: Readonly<Record<ContainerKind, number>>;
}

/** What each open order is served on, in the order of the list. An order that is not on the menu is left out. */
export function orderedOn(
  orders: readonly { recipeId: string }[],
  menu: readonly RecipeDef[],
): ContainerKind[] {
  return orders.flatMap((o) => menu.find((r) => r.id === o.recipeId)?.container ?? []);
}

/**
 * The kind a chef takes from a rack with so many plates and bowls: the only one there. Of two, each order,
 * the oldest first, gets one dish of its kind that is about, and the rack gives what the first order left
 * without one is served on. When none is left: what the oldest order is served on; without an order a
 * plate. Null for an empty rack.
 */
export function rackGives(plates: number, bowls: number, needs: DishNeeds): ContainerKind | null {
  if (plates <= 0 && bowls <= 0) return null;
  if (bowls <= 0) return "plate";
  if (plates <= 0) return "bowl";
  const about = { ...needs.about };
  for (const kind of needs.ordered) {
    if (about[kind] <= 0) return kind;
    about[kind] -= 1;
  }
  return needs.ordered[0] ?? "plate";
}
