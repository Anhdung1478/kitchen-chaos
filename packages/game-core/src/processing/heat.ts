// Heat (contracts §3.8, §5.5, O-13, G3, G7): cooking progress, the burn timer with its warning,
// burning and ignition, for every stove and grill in station id order. Off heat nothing changes.
import type { GameEvent } from "@kc/shared";
import type { CookMethod, CookwareId } from "@kc/game-content";
import { content, ticks, transitionFor, tuning } from "../content";
import { contentsOf, playerOf, stationItem, type Item } from "../items";
import type { StationInstance } from "../level";
import type { MatchState } from "../match";

/** The station with that id; throws on an unknown id. */
function station(state: MatchState, stationId: number): StationInstance {
  const s = state.level.stations[stationId - 1];
  if (s?.id !== stationId) throw new Error(`no station ${stationId}`);
  return s;
}

/** The ingredient becomes burnt: method kept, progress reset. Bread burns with its fillings. */
function burn(state: MatchState, item: Item): void {
  item.state = "burnt";
  item.progressTicks = 0;
  item.progressVia = null;
  for (const filling of contentsOf(state, item)) burn(state, filling);
}

/** What a station heats: the vessel carrying the burn timer, its method and its ingredients. */
interface Heated {
  vessel: Item;
  via: CookMethod;
  ingredients: Item[];
}

function heatedOn(state: MatchState, s: StationInstance): Heated | null {
  const item = stationItem(state, s.id);
  if (item === null) return null;
  if (s.type === "stove" && item.kind === "cookware") {
    const via = content().cookware(item.def as CookwareId).method;
    return { vessel: item, via, ingredients: contentsOf(state, item) };
  }
  if (s.type === "grill" && item.kind === "ingredient") {
    return { vessel: item, via: "grill", ingredients: [item] };
  }
  return null;
}

/** Burn step (runs before the cooking step, G3). */
function burnStep(state: MatchState, s: StationInstance, h: Heated, events: GameEvent[]): void {
  const { ingredients, vessel } = h;
  if (ingredients.length === 0) return;
  if (!ingredients.every((i) => i.state === "cooked" || i.state === "burnt")) return;
  const t = tuning();
  vessel.burnTicks += 1;
  if (vessel.burnTicks === ticks(t.burnWarnSeconds)) {
    events.push({ e: "burnWarning", itemId: vessel.id });
  }
  if (vessel.burnTicks === ticks(t.burnSeconds)) {
    for (const i of ingredients) burn(state, i);
    events.push({ e: "burnt", itemId: vessel.id });
  }
  // >=, not ===: a burnt vessel carried off its fire (past 840) ignites the next station that heats it.
  if (vessel.burnTicks >= ticks(t.burnSeconds + t.igniteSeconds)) {
    igniteStation(state, s.id, events);
  }
}

/** Cooking step: each raw or chopped ingredient with a transition by `via`, in contents order. */
function cookStep(state: MatchState, h: Heated, events: GameEvent[]): void {
  for (const item of h.ingredients) {
    if (item.state !== "raw" && item.state !== "chopped") continue;
    const transition = transitionFor(content().ingredient(item.def), item.state, h.via);
    if (transition === undefined) continue;
    if (item.progressVia !== h.via) {
      item.progressVia = h.via;
      item.progressTicks = 0;
    }
    item.progressTicks += 1;
    if (item.progressTicks < ticks(transition.seconds)) continue;
    item.state = "cooked";
    item.method = h.via;
    item.progressTicks = 0;
    item.progressVia = null;
    events.push({ e: "cookDone", itemId: item.id });
    if (item.lastHandler !== null) {
      const player = playerOf(state, item.lastHandler);
      if (player !== null) player.stats.itemsCooked += 1;
    }
  }
}

/** Cooking progress, burn timers, warnings, burning and ignition for every stove and grill (station id order). */
export function tickHeat(state: MatchState, events: GameEvent[]): void {
  for (const s of state.level.stations) {
    if (s.fire !== null) continue;
    const heated = heatedOn(state, s);
    if (heated === null) continue;
    burnStep(state, s, heated, events);
    cookStep(state, heated, events);
  }
}

/** No-op on a station that is already burning or is not flammable (G7). */
export function igniteStation(state: MatchState, stationId: number, events: GameEvent[]): void {
  const s = station(state, stationId);
  if (s.fire !== null || !content().stationTypes[s.type].flammable) return;
  s.fire = { spreadTicks: 0, sprayTicks: 0 };
  events.push({ e: "fireStart", stationId });
  burnEverythingOn(state, stationId);
}

/**
 * Every ingredient on the station, including inside cookware, a container or bread on it, becomes "burnt". The burn
 * timer of a vessel with food (cookware, or the ingredient on a grill) moves to the burnt mark with it: burnt food
 * gives no more warning, and it ignites igniteSeconds later if it is still heated after the fire.
 */
export function burnEverythingOn(state: MatchState, stationId: number): void {
  const item = stationItem(state, stationId); // throws on an unknown station
  if (item !== null) burnItem(state, item, station(state, stationId).type === "grill");
}

/** burnEverythingOn for one item, wherever it lies: a vessel stays and its food burns, an ingredient burns. */
export function burnItem(state: MatchState, item: Item, onGrill: boolean): void {
  const hasTimer =
    item.kind === "cookware" ? item.contents.length > 0 : item.kind === "ingredient" && onGrill;
  if (hasTimer) item.burnTicks = Math.max(item.burnTicks, ticks(tuning().burnSeconds));
  if (item.kind === "ingredient") burn(state, item);
  else if (item.kind === "cookware" || item.kind === "container") {
    for (const child of contentsOf(state, item)) {
      if (child.kind === "ingredient") burn(state, child);
    }
  }
}
