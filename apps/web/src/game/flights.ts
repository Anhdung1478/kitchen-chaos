// Thrown items as they are drawn (network-protocol.md §5.3): the whole flight is shown
// INTERP_DELAY_TICKS in the past, from the thrower's hands to where the item ends up, although the
// view already has the newest state. Until its flight is drawn an item stays in the hands (the
// chef's throwing arm swings meanwhile), then it follows the snapshots' positions, and from the last
// one it goes on to its landing place at the speed of the throw; a throw nothing took goes there in a
// second hop, to the counter the server chose. What the server says happened to
// the item in the meantime (a catch, a landing on a station) is held back until it is seen.
// A throw from right beside a station can start and end between two snapshots: the event tells of it, and
// its way is drawn from the hands of the chef as it stood at the throw, wherever it has turned since.
// Pure: no clock and no DOM; the caller passes the ticks.
import { TUNING } from "@kc/game-content";
import { SNAPSHOT_EVERY_TICKS } from "@kc/shared";
import type { GameEvent } from "../net/protocol";
import { TICK_RATE } from "../net/protocol";
import { INTERP_DELAY_TICKS } from "./clock";
import type { EntityView, ItemView } from "./entityView";
import { facingFromWire, PoseBuffer, type Pose2D } from "./interpolation";

/** Where a flying item is drawn; positions in tiles, facing = direction of flight in radians. */
export interface FlyingPose extends Pose2D {
  /** How far it has fallen from flying height into the water, 0 to 1. */
  fall: number;
  /** How far above flying height it is on its hop to a counter after a miss, in tiles. */
  hop: number;
}

/** Falling into the water takes at least this long, in ticks. */
const FALL_TICKS = 6;
/** The way from the last known position to the landing place takes at most this long, in ticks. */
const LANDING_MAX_TICKS = 12;
/**
 * The hop of a missed throw to the counter the server chose: at the speed of the throw, but never shorter
 * than an eye needs to follow it, and never so long that the item seems to be nowhere; in ticks.
 */
const HOP_MIN_TICKS = 15;
const HOP_MAX_TICKS = 30;
/** A throw is seen in the air at least this long, however near the place that takes it; in ticks. */
const FLIGHT_MIN_TICKS = 6;
/** The height of the hop over its middle, in tiles: a part of it for every tile it goes, up to a limit. */
const HOP_HEIGHT = 0.4;
const HOP_HEIGHT_PER_TILE = 0.1;
const HOP_HEIGHT_MAX = 0.9;
/** Positions come in hundredths of a tile, so a flight along the edge of a tile may be drawn just beside it. */
const EDGE = 0.02;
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
  startsAt: number;
  /** The render tick at which the item is there. */
  arrivesAt: number;
  /** The height of its hop, 0 for a landing on the line of the flight. */
  hop: number;
}

interface HeldEvent {
  event: GameEvent;
  /** The server tick at which it came. */
  atTick: number;
}

/** A throw the server told of, until the next snapshot shows what became of it. */
interface Launch {
  readonly slot: number;
  /** Where the chef may have stood when it threw: at the press, or in the snapshots before and after. */
  readonly stood: Pose2D[];
  /** `stood` is from the press itself. */
  readonly exact: boolean;
  readonly held: HeldEvent[];
}

/** The own chef as it threw, until the server has answered that input. */
interface Press {
  readonly slot: number;
  readonly seq: number;
  readonly stood: Pose2D;
}

interface Flight {
  readonly poses: PoseBuffer;
  /** No snapshot showed it in the air: it starts from the hands of the chef that stood in one of these. */
  stood: readonly Pose2D[] | null;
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
  /** The tile of a station. */
  tile?: { x: number; y: number };
}

/** The flight, had it gone straight on from its last snapshot until the next one, comes over the tile. */
function isAhead(f: Flight, tile: { x: number; y: number }): boolean {
  const { x, y, facing } = f.pose;
  for (let i = 0; i <= SNAPSHOT_EVERY_TICKS; i++) {
    const dx = x + Math.cos(facing) * f.speed * i - tile.x;
    const dy = y + Math.sin(facing) * f.speed * i - tile.y;
    if (dx >= -EDGE && dx <= 1 + EDGE && dy >= -EDGE && dy <= 1 + EDGE) return true;
  }
  return false;
}

/** Where a chef holds an item, and which way a throw leaves from there. */
function handsOf(chef: Pose2D): Pose2D {
  const { x, y, facing } = chef;
  return {
    x: x + Math.cos(facing) * HAND_REACH,
    y: y + Math.sin(facing) * HAND_REACH,
    facing,
  };
}

function standing(view: EntityView, slot: number): Pose2D | null {
  const p = view.players.get(slot);
  return p === undefined ? null : { x: p.x, y: p.y, facing: facingFromWire(p.facing) };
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
  private readonly launches = new Map<number, Launch>();
  private presses: Press[] = [];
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
          ...this.newFlight(item.id, tick, { x, y, facing }),
          waiting: !first,
          airborne: true,
          held: this.launches.get(item.id)?.held ?? [],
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
    for (const [id, { slot, stood, exact, held }] of this.launches) {
      if (first || this.flights.has(id)) continue;
      // Another chef may have turned to throw since the snapshot before, or away before this one.
      const now = exact ? null : standing(view, slot);
      if (now !== null) stood.push(now);
      const f = this.newFlight(id, tick, { x: 0, y: 0, facing: 0 });
      this.flights.set(id, { ...f, stood, speed: TUNING.throwSpeed / TICK_RATE, held });
    }
    this.launches.clear();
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

  private newFlight(id: number, tick: number, at: Pose2D): Flight {
    return {
      poses: new PoseBuffer(),
      stood: null,
      from: this.holders.get(id) ?? -1,
      waiting: true,
      firstTick: tick,
      lastTick: tick,
      airborne: false,
      landed: false,
      landing: null,
      speed: 0,
      pose: { ...at, fall: 0, hop: 0 },
      drawnTick: tick,
      held: [],
    };
  }

  /** The own chef, standing like this, pressed to throw with input `seq`. */
  press(slot: number, seq: number, stood: Pose2D): void {
    this.presses.push({ slot, seq, stood });
  }

  /** The server has answered every input up to `ack`: their events have come. */
  answered(ack: number): void {
    if (this.presses.length > 0) this.presses = this.presses.filter((p) => p.seq > ack);
  }

  /**
   * Keeps an event about an item in flight until it is seen; false = nothing to wait for. `view` is that
   * of the snapshot before the event.
   */
  hold(event: GameEvent, atTick: number, view: EntityView): boolean {
    const id = handledItem(event);
    if (id === null) return false;
    const waiting = (this.flights.get(id) ?? this.launches.get(id))?.held;
    if (waiting === undefined) {
      if (event.e === "throw") {
        const { slot } = event;
        const pressed = this.presses.find((p) => p.slot === slot);
        const stood = pressed?.stood ?? standing(view, slot);
        this.launches.set(id, {
          slot,
          stood: stood === null ? [] : [stood],
          exact: pressed !== undefined,
          held: [],
        });
      }
      return false;
    }
    waiting.push({ event, atTick });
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
      if (f.waiting && f.stood !== null) {
        const from = this.handsAtThrow(f, f.stood, view.items.get(id), view, chefs);
        if (from === null) {
          f.held.forEach(see);
          this.flights.delete(id);
          continue;
        }
        Object.assign(f.pose, from);
        f.poses.push(f.lastTick, f.pose);
      }
      f.waiting = false;
      if (f.airborne || renderTick <= f.lastTick) {
        f.poses.sample(renderTick, f.pose);
        f.pose.fall = 0;
        f.pose.hop = 0;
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

  /** The hands it left: of the ways the chef may have stood, those nearest to where the item went. */
  private handsAtThrow(
    f: Flight,
    stood: readonly Pose2D[],
    item: ItemView | undefined,
    view: EntityView,
    chefs: Chefs,
  ): Pose2D | null {
    const hands = stood.map(handsOf);
    const place =
      hands.length > 1 && item !== undefined ? this.placeOf(f, item, view, chefs) : null;
    let best = hands[0] ?? null;
    if (best === null || place === null) return best;
    const way = (h: Pose2D): number => Math.hypot(place.x - h.x, place.y - h.y);
    for (const h of hands) if (way(h) < way(best)) best = h;
    return best;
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
      const way = Math.hypot(dx, dy);
      const ticks = f.speed > 0 ? way / f.speed : 0;
      // Only a place the flight was not heading for is hopped to; whoever takes the item on its way
      // there gets it straight into the hands.
      const hops = f.landing === null && place.tile !== undefined && !isAhead(f, place.tile);
      const least = hops
        ? HOP_MIN_TICKS
        : place.fall === 1 || pose.fall > 0
          ? FALL_TICKS
          : FLIGHT_MIN_TICKS - (f.drawnTick - f.firstTick);
      const most = hops ? HOP_MAX_TICKS : LANDING_MAX_TICKS;
      f.landing = {
        to: place.to,
        startsAt: f.drawnTick,
        arrivesAt: f.drawnTick + Math.min(most, Math.max(least, ticks)),
        hop: hops ? Math.min(HOP_HEIGHT_MAX, HOP_HEIGHT + HOP_HEIGHT_PER_TILE * way) : 0,
      };
    }
    const { startsAt, arrivesAt, hop } = f.landing;
    if (renderTick >= arrivesAt) return true;
    const share = (renderTick - f.drawnTick) / (arrivesAt - f.drawnTick);
    pose.x += dx * share;
    pose.y += dy * share;
    pose.fall += (place.fall - pose.fall) * share;
    const done = (renderTick - startsAt) / (arrivesAt - startsAt);
    pose.hop = hop > 0 ? hop * 4 * done * (1 - done) : pose.hop * (1 - share);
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
          : { to: `station ${loc.id}`, x: s.x + 0.5, y: s.y + 0.5, fall: 0, tile: s };
      }
      case "held": {
        const chef = chefs.find((c) => c.slot === loc.slot);
        if (chef === undefined) return null;
        const { x, y } = handsOf(chef);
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
