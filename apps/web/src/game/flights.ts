// Thrown items as they are drawn (network-protocol.md §5.3): the whole flight is shown
// INTERP_DELAY_TICKS in the past, from the thrower's hands to where the item ends up, although the
// view already has the newest state. Until its flight is drawn an item stays in the hands (the
// chef's throwing arm swings meanwhile), then it follows the snapshots' positions, and from the last
// one it goes on to its landing place at the speed of the throw. What the server says happened to
// the item in the meantime (a catch, a landing on a station) is held back until it is seen.
// Pure: no clock and no DOM; the caller passes the ticks.
import { SNAPSHOT_EVERY_TICKS } from "@kc/shared";
import type { GameEvent } from "../net/protocol";
import { TICK_RATE } from "../net/protocol";
import { INTERP_DELAY_TICKS } from "./clock";
import type { EntityView, ItemView } from "./entityView";
import { PoseBuffer, type Pose2D } from "./interpolation";

/** Where a flying item is drawn; positions in tiles, facing = direction of flight in radians. */
export interface FlyingPose extends Pose2D {
  /** How far it has fallen from flying height to the floor or the water, 0 to 1. */
  fall: number;
}

/** Falling to the floor or into the water takes at least this long, in ticks. */
const FALL_TICKS = 6;
/** The way from the last known position to the landing place takes at most this long, in ticks. */
const LANDING_MAX_TICKS = 12;
/**
 * An event held back longer than this, in ticks, is not worth a sound or an effect any more. Only a
 * tab that draws no frames (a hidden one) holds them that long.
 */
const STALE_TICKS = TICK_RATE;
/** How far in front of a chef's centre an item is held, in tiles. */
const HAND_REACH = 0.5;

/** The way from the last position in the air to the landing place. */
interface Landing {
  /** The kind and id of the place; another place (the item was picked up meanwhile) starts anew. */
  to: string;
  /** The render tick at which the item is there. */
  arrivesAt: number;
}

interface HeldEvent {
  event: GameEvent;
  /** The server tick at which it came. */
  atTick: number;
}

interface Flight {
  readonly poses: PoseBuffer;
  /** The slot whose hands it left, or −1. */
  readonly from: number;
  /** Nothing of the flight has been drawn yet: the item is still where it was. */
  waiting: boolean;
  firstTick: number;
  /** The newest snapshot that showed it in the air. */
  lastTick: number;
  /** In the air in the newest snapshot. */
  airborne: boolean;
  /** A snapshot has shown it at its landing place. */
  landed: boolean;
  landing: Landing | null;
  /** Tiles per tick. */
  speed: number;
  readonly pose: FlyingPose;
  /** The render tick `pose` belongs to. */
  drawnTick: number;
  readonly held: HeldEvent[];
}

type Chefs = readonly { slot: number; x: number; y: number; facing: number }[];

interface Place {
  to: string;
  x: number;
  y: number;
  /** The FlyingPose.fall it ends with. */
  fall: 0 | 1;
}

/** The item an event is about, when what it tells is seen on that item. */
function handledItem(e: GameEvent): number | null {
  switch (e.e) {
    case "pickup":
    case "place":
    case "throw":
    case "catch":
    case "trash":
      return e.itemId;
    default:
      return null;
  }
}

export class Flights {
  private readonly flights = new Map<number, Flight>();
  /** Who held each item in the newest snapshot. */
  private readonly holders = new Map<number, number>();

  /** The item is drawn by its flight, not yet by its place in the view. */
  has(itemId: number): boolean {
    return this.flights.has(itemId);
  }

  /** The chef is drawn with something in the hands: a catch counts once it arrives, a throw once it leaves. */
  carrying(slot: number, view: EntityView): boolean {
    const item = view.heldBy(slot);
    if (item !== null && !this.flights.has(item.id)) return true;
    for (const f of this.flights.values()) if (f.waiting && f.from === slot) return true;
    return false;
  }

  /**
   * The view after a snapshot. Returns the events that were held back for an item that is in the air
   * again: they are over. Without the stale ones, as in draw.
   */
  onSnapshot(view: EntityView, tick: number, first: boolean): GameEvent[] {
    const over: GameEvent[] = [];
    for (const item of view.flyingItems()) {
      if (item.loc.t !== "fly") continue;
      const { x, y, dx, dy } = item.loc;
      const facing = Math.atan2(dy, dx);
      let f = this.flights.get(item.id);
      if (f === undefined) {
        f = {
          poses: new PoseBuffer(),
          from: this.holders.get(item.id) ?? -1,
          waiting: !first,
          firstTick: tick,
          lastTick: tick,
          airborne: true,
          landed: false,
          landing: null,
          speed: 0,
          pose: { x, y, facing, fall: 0 },
          drawnTick: tick,
          held: [],
        };
        this.flights.set(item.id, f);
      } else if (!f.airborne) {
        // Thrown again before its landing was seen: from where it is drawn on to the new flight.
        for (const h of f.held.splice(0)) if (tick - h.atTick <= STALE_TICKS) over.push(h.event);
        if (!f.waiting) {
          f.poses.clear();
          f.poses.push(Math.min(f.drawnTick, tick - 1), f.pose);
        }
        f.airborne = true;
        f.landed = false;
        f.landing = null;
      }
      f.poses.push(tick, { x, y, facing });
      f.lastTick = tick;
      f.speed = Math.hypot(dx, dy) / TICK_RATE;
    }
    for (const [id, f] of this.flights) {
      const item = view.items.get(id);
      if (item?.loc.t === "fly") continue;
      f.airborne = false;
      if (item !== undefined) f.landed = true;
    }
    this.holders.clear();
    for (const slot of view.players.keys()) {
      const item = view.heldBy(slot);
      if (item !== null) this.holders.set(item.id, slot);
    }
    return over;
  }

  /** Keeps an event about an item in flight until it is seen; false = nothing to wait for. */
  hold(event: GameEvent, atTick: number): boolean {
    const id = handledItem(event);
    const f = id === null ? undefined : this.flights.get(id);
    if (f === undefined) return false;
    f.held.push({ event, atTick });
    return true;
  }

  /**
   * Draws at `renderTick`: writes every item in flight into `out` (its poses are reused) and returns
   * the events that are seen now, without those that are long over. `chefs` are the chefs as drawn in this frame.
   */
  draw(
    renderTick: number,
    view: EntityView,
    chefs: Chefs,
    out: Map<number, FlyingPose>,
  ): GameEvent[] {
    out.clear();
    const seen: GameEvent[] = [];
    const see = (h: HeldEvent): void => {
      if (renderTick + INTERP_DELAY_TICKS - h.atTick <= STALE_TICKS) seen.push(h.event);
    };
    for (const [id, f] of this.flights) {
      if (f.waiting && renderTick < f.firstTick) continue;
      f.waiting = false;
      if (f.airborne || renderTick <= f.lastTick) {
        f.poses.sample(renderTick, f.pose);
        f.pose.fall = 0;
        // A catch that was thrown on at once: seen when the drawn time reaches it.
        while (f.airborne && f.held.length > 0 && f.held[0]!.atTick <= renderTick) {
          see(f.held.shift()!);
        }
      } else if (this.land(f, renderTick, view.items.get(id), view, chefs)) {
        f.held.forEach(see);
        this.flights.delete(id);
        continue;
      }
      f.drawnTick = renderTick;
      out.set(id, f.pose);
    }
    return seen;
  }

  /** Moves the item on to its landing place; true once it is there. */
  private land(
    f: Flight,
    renderTick: number,
    item: ItemView | undefined,
    view: EntityView,
    chefs: Chefs,
  ): boolean {
    if (f.drawnTick < f.lastTick) {
      f.poses.sample(f.lastTick, f.pose);
      f.drawnTick = f.lastTick;
    }
    const { pose } = f;
    const place = this.placeOf(f, item, view, chefs);
    if (place === null) return true;
    const dx = place.x - pose.x;
    const dy = place.y - pose.y;
    if (f.landing?.to !== place.to) {
      const ticks = f.speed > 0 ? Math.hypot(dx, dy) / f.speed : 0;
      const least = place.fall === 1 || pose.fall > 0 ? FALL_TICKS : 0;
      f.landing = {
        to: place.to,
        arrivesAt: f.drawnTick + Math.min(LANDING_MAX_TICKS, Math.max(least, ticks)),
      };
    }
    const { arrivesAt } = f.landing;
    if (renderTick >= arrivesAt) return true;
    const share = (renderTick - f.drawnTick) / (arrivesAt - f.drawnTick);
    pose.x += dx * share;
    pose.y += dy * share;
    pose.fall += (place.fall - pose.fall) * share;
    return false;
  }

  /** Where the item ends up as far as the view knows; null when there is no way to it to draw. */
  private placeOf(
    f: Flight,
    item: ItemView | undefined,
    view: EntityView,
    chefs: Chefs,
  ): Place | null {
    if (item === undefined) {
      // Gone from the air: into the water, on the line of the flight. Gone after it had landed:
      // somebody already used it up.
      if (f.landed) return null;
      const way = f.speed * SNAPSHOT_EVERY_TICKS; // at most this far beyond the last snapshot
      const at = this.lastPose;
      f.poses.sample(f.lastTick, at);
      const x = at.x + Math.cos(at.facing) * way;
      const y = at.y + Math.sin(at.facing) * way;
      return { to: "water", x, y, fall: 1 };
    }
    const { loc } = item;
    switch (loc.t) {
      case "station": {
        const s = view.stations.get(loc.id);
        return s === undefined
          ? null
          : { to: `station ${loc.id}`, x: s.x + 0.5, y: s.y + 0.5, fall: 0 };
      }
      case "held": {
        const chef = chefs.find((c) => c.slot === loc.slot);
        if (chef === undefined) return null;
        const x = chef.x + Math.cos(chef.facing) * HAND_REACH;
        const y = chef.y + Math.sin(chef.facing) * HAND_REACH;
        return { to: `chef ${loc.slot}`, x, y, fall: 0 };
      }
      case "in": {
        const container = view.items.get(loc.item);
        // Cookware is never in a container itself, so this ends after one step.
        return container === undefined || container.loc.t === "in"
          ? null
          : this.placeOf(f, container, view, chefs);
      }
      case "floor":
        return { to: `floor ${loc.x} ${loc.y}`, x: loc.x, y: loc.y, fall: 1 };
      case "fly":
        return null;
    }
  }

  private readonly lastPose: Pose2D = { x: 0, y: 0, facing: 0 };
}
