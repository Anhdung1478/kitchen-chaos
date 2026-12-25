import { getRecipe, type ContainerKind, type RecipeDef } from "@kc/game-content";
import { isWalkableTile, type LevelRuntime } from "@kc/game-core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode,
} from "react";
import { Vector3 } from "three";
import { resolveBindings } from "../../game/bindings";
import { isOut } from "../../game/coreAdapter";
import { keyLabel } from "../../game/keyLabels";
import { useRuntimeHolder } from "../../game/matchController";
import type { ChefFrame, MatchRuntime } from "../../game/runtime";
import { exactDish } from "../../game/view/dishLookup";
import { promptLabel } from "../../game/view/promptLabel";
import type { T } from "../../i18n/types";
import { useT } from "../../i18n/useT";
import { anchors, type AddObstacle, type Placement } from "../../scene/anchors";
import type { PileSpot } from "../../scene/promptPlacement";
import { MATCH_CHEF_SCALE } from "../../scene/chefObject";
import { latestFrame } from "../../scene/frameBus";
import { sceneLookup } from "../../scene/sceneLookup";
import { stationIndicator } from "../../game/view/stationIndicators";
import { useMatchHud } from "../../state/matchHud";
import { useSettings } from "../../state/settings";
import { useTargetStore } from "../../state/target";
import { Badge } from "../../ui/Badge";
import { cx } from "../../ui/cx";
import { hudLayoutFor } from "../../ui/hudLayout";
import { KeyCap } from "../../ui/KeyCap";
import { ProgressRing, setRingValue } from "../../ui/ProgressRing";
import { MOTION_MS } from "../../ui/theme";
import { useViewport } from "../../ui/useViewport";
import styles from "./WorldLabels.module.css";
import {
  canHandIn,
  cleanDishes,
  fieldSlots,
  fireRingsOf,
  heldRingsOf,
  ringsOf,
  sameFireRingSet,
  sameHeldRingSet,
  sameRingSet,
  sameSlots,
  sameStacks,
  servingWindowNear,
  stacksOf,
  stationOfItem,
  windowPassesOf,
  type FireRingMark,
  type HeldRingMark,
  type RingMark,
  type StackMark,
} from "./worldLabelFeed";

/** How long the short-lived labels stay. */
export const BUBBLE_MS = 1500;
export const DONE_RING_MS = 600;
export const SCORE_POP_MS = 1000;

/** Every tag is whole this long into play; then my own goes and the others shorten. */
export const TAGS_WHOLE_MS = 4000;
/** My tag comes back for this long when I may have lost sight of my chef. */
export const TAG_AGAIN_MS = 2000;

/**
 * Heights above the floor (world units). A name tag's is over what a chef holds while facing up, and
 * well clear of the tallest hat of a chef drawn at MATCH_CHEF_SCALE; higher, it meets the food on the
 * counter behind.
 */
export const NAME_LIFT = 2.35;
const OVER_CHEF_LIFT = 2.1;
export const HELD_RING_LIFT = 1.05 * MATCH_CHEF_SCALE;
export const HELD_RING_FORWARD = 0.42 * MATCH_CHEF_SCALE;
/** In the upper half of the flames over a burning tile. */
export const FIRE_RING_LIFT = 0.55;
/**
 * Between the prompt and the middle of its target, in tiles as wide as one is on screen: the prompt's
 * edge is on the border of the tile, and what is in the tile is whole. In pixels it is never less than
 * the ring's radius and a gap.
 */
export const PROMPT_CLEARANCE = 0.6;
const RING_CLEARANCE = 28;
/** The stations of the dishes: the prompt hangs right on their edge, or on the pile that stands on them. */
const DISH_STATIONS: ReadonlySet<string | undefined> = new Set([
  "sink",
  "dish-rack",
  "plate-stack",
  "bowl-stack",
]);
/** How big the acting chef is drawn, around the point `CHEF_MID` above the floor, in tiles as one is on screen. */
export const CHEF_MID = 0.9;
export const CHEF_SIZE = { w: 1.05, h: 1.9 } as const;
/**
 * A count hangs over the middle of its pile, this far above where the next dish would lie: clear of the
 * far edge of the top dish, which the slanting camera shows higher up. The dishes on a rack are smaller.
 */
export const COUNT_LIFT = { stack: 0.58, rack: 0.44 } as const;
/** The two counts of a rack are this much further apart than its two piles, in tiles for each. */
export const COUNT_SPREAD = 0.28;
/** The counts of the dishes: they keep clear of the prompt and of each other. */
export const COUNT_GROUP = "count";
/**
 * The tip of the hand-in arrow, above the top of a window's counter: high enough that the whole arrow
 * stands clear of the header and its posts.
 */
export const HAND_IN_LIFT = 1.6;
/** The anchor group of the chefs' name tags: kept apart from each other and clear of the prompt. */
export const NAME_TAG_GROUP = "nametag";
export const NAME_TAG_PLACE: Placement = { at: "chef", avoidGroups: [NAME_TAG_GROUP] };
/** The rings of carried vessels: kept clear of the name tags (painted above them) and of each other. */
export const HELD_RING_GROUP = "held-ring";
const RING_SIZE = 32;
export const HELD_RING_PLACE: Placement = {
  at: "centred",
  size: { w: RING_SIZE, h: RING_SIZE },
  avoidGroups: [NAME_TAG_GROUP, HELD_RING_GROUP],
};
/** A bubble hangs over its chef's head, and moves clear of the name tags there. */
export const BUBBLE_PLACE: Placement = { at: "around", avoidGroups: [NAME_TAG_GROUP] };

/** How the prompt is placed; the caller adds the chef to keep clear of. */
export const PROMPT_PLACE = {
  at: "station",
  clearance: RING_CLEARANCE,
  clearanceTiles: PROMPT_CLEARANCE,
  avoidSize: CHEF_SIZE,
  avoidFood: true,
  avoidGroups: [NAME_TAG_GROUP, HELD_RING_GROUP],
} as const satisfies Placement;

/** The throw label over a teammate; the caller says which one, and adds the chef who throws. */
export const THROW_TAG_PLACE = {
  at: "tag",
  avoidSize: CHEF_SIZE,
  avoidFood: true,
  avoidGroups: [NAME_TAG_GROUP, HELD_RING_GROUP],
} as const satisfies Placement;

/** The sides a count goes to when its first one is taken, or would hide what is on a neighbour. */
const STACK_SPOTS: readonly PileSpot[] = [
  { at: "over", cost: 0 },
  { at: "front", cost: 0.3 },
  { at: "left", cost: 0.4 },
  { at: "right", cost: 0.4 },
];

/**
 * Where the counts of a station may be. A rack is small and stands among crates: with a wall at its left
 * or right the counts go there before they hide anything.
 */
export function countSpots(level: LevelRuntime, stationId: number): readonly PileSpot[] {
  const s = level.stations[stationId - 1];
  if (s?.type !== "dish-rack") return STACK_SPOTS;
  const isWall = (dx: number) =>
    !isWalkableTile(level, s.x + dx, s.y) &&
    !level.stations.some((o) => o.x === s.x + dx && o.y === s.y);
  const at = isWall(-1) ? "left" : isWall(1) ? "right" : null;
  if (at === null) return STACK_SPOTS;
  // The prompt may hang there too: then they are higher or lower than that.
  return [
    ...STACK_SPOTS,
    { at, cost: 0.1 },
    { at, past: -1, cost: 0.2 },
    { at, past: 1, cost: 0.2 },
  ];
}

/** How the count of the dishes of one kind on a station is placed. */
export function countPlace(level: LevelRuntime, stationId: number, kind: ContainerKind): Placement {
  return {
    at: "pile",
    avoidGroups: [COUNT_GROUP],
    pile: {
      station: stationId,
      middle: (out) => sceneLookup()?.itemAnchor(stationId, out) === true,
      other: (out) =>
        sceneLookup()?.pileTop(stationId, kind === "plate" ? "bowl" : "plate", out) === true,
      spots: countSpots(level, stationId),
    },
  };
}

/** How much it matters that a name tag leaves these in sight: held, laid down, in a crate or a stack. */
const FOOD_HELD = 20;
const FOOD_LAID = 6;
const FOOD_STORED = 3;
/** The basin of a sink: the prompt of another station leaves it in sight, a name tag need not. */
const BASIN = 0;
/** What a throw can go to: the throw label over a chef must not seem to mean it. */
const TAKES_THROW = -1;
const THROW_STATIONS: ReadonlySet<string> = new Set(["board", "grill", "stove"]);
/** Where a chef holds things: this far before the middle of the chef, and the middle of a thing there. */
const HOLD_FORWARD = 0.42 * MATCH_CHEF_SCALE;
const HOLD_LIFT = 0.82 * MATCH_CHEF_SCALE;

/** What the labels leave in sight: the chefs on the field, what they hold, and what lies on or is in the stations. */
export function listObstacles(
  view: MatchRuntime["view"],
  chefs: readonly Pick<ChefFrame, "slot" | "x" | "y" | "facing" | "flags">[],
  add: AddObstacle,
  lookup = sceneLookup(),
): void {
  for (const c of chefs) {
    if (isOut(c)) continue;
    const s = MATCH_CHEF_SCALE;
    add(c.x, 0.6 * s, c.y, 0.75 * s, 1.1 * s, null, c.slot);
    if (view.heldBy(c.slot) === null) continue;
    const x = c.x + Math.cos(c.facing) * HOLD_FORWARD;
    const z = c.y + Math.sin(c.facing) * HOLD_FORWARD;
    add(x, HOLD_LIFT, z, 0.62 * s, 0.6 * s, FOOD_HELD, c.slot);
  }
  if (lookup === null) return;
  for (const s of view.stations.values()) {
    if (s.type === "sink" && lookup.itemAnchor(s.id, foodPoint)) {
      const { x, y, z } = foodPoint;
      add(x, y, z, 0.6, 0.5, BASIN, -1, s.id);
    }
    if (THROW_STATIONS.has(s.type) && lookup.itemAnchor(s.id, foodPoint)) {
      const { x, y, z } = foodPoint;
      add(x, y, z, 0.9, 0.8, TAKES_THROW, -1, s.id);
    }
    const laid = view.onStation(s.id) !== null;
    const dishes = cleanDishes(s);
    const stacked = dishes !== null && dishes.plates + dishes.bowls > 0;
    if (!laid && s.type !== "crate" && !stacked) continue;
    if (!lookup.itemAnchor(s.id, foodPoint)) continue;
    const { x, y, z } = foodPoint;
    // A pile hides nothing of itself: the box is as much higher as the pile is, as the camera shows it.
    let rise = 0;
    for (const kind of stacked ? DISH_KINDS : []) {
      if (lookup.pileTop(s.id, kind, pilePoint)) rise = Math.max(rise, pilePoint.y - y);
    }
    const seen = rise * UPRIGHT_SHOWN;
    // The two piles of a rack stand towards two corners of its tile.
    if (s.type === "dish-rack") add(x, y + rise / 2, z, 0.9, 0.78 + seen, FOOD_STORED, -1, s.id);
    else
      add(x, y + 0.13 + rise / 2, z, 0.68, 0.62 + seen, laid ? FOOD_LAID : FOOD_STORED, -1, s.id);
  }
}

type World = (out: Vector3) => boolean;

const foodPoint = new Vector3();
const pilePoint = new Vector3();
const DISH_KINDS: readonly ContainerKind[] = ["plate", "bowl"];
/** How much of a height the camera shows, which looks down at 55 degrees. */
const UPRIGHT_SHOWN = Math.cos((55 * Math.PI) / 180);
const HIDDEN = { visibility: "hidden" } as const;

/** The chef as the last frame drew it; null for one who is away or knocked out. */
function drawnChef(slot: number): ChefFrame | null {
  const frame = latestFrame();
  if (frame === null) return null;
  for (const c of frame.chefs) if (c.slot === slot) return isOut(c) ? null : c;
  return null;
}

function chefPoint(slot: number, lift: number): World {
  return (out) => {
    const c = drawnChef(slot);
    if (c === null) return false;
    out.set(c.x, lift, c.y);
    return true;
  };
}

function heldCookwarePoint(slot: number): World {
  return (out) => {
    const c = drawnChef(slot);
    if (c === null) return false;
    out.set(
      c.x + Math.cos(c.facing) * HELD_RING_FORWARD,
      HELD_RING_LIFT,
      c.y + Math.sin(c.facing) * HELD_RING_FORWARD,
    );
    return true;
  };
}

function stationPoint(id: number, at: "item" | "ring", lift: number): World {
  return (out) => {
    const lookup = sceneLookup();
    if (lookup === null) return false;
    const found = at === "item" ? lookup.itemAnchor(id, out) : lookup.ringAnchor(id, out);
    if (!found) return false; // a station the level does not have: hidden, not at the origin
    out.y += lift;
    return true;
  };
}

/** Where the prompt over a station is placed from. */
export function promptPoint(id: number, type: string | undefined): World {
  return stationPoint(id, DISH_STATIONS.has(type) ? "item" : "ring", 0);
}

/**
 * The least room between a station and its prompt: for the ring, which in a small window is wider than
 * the tile. The dishes have none, but for a sink while someone washes there.
 */
export function ringClearance(view: MatchRuntime["view"], id: number): number {
  const none = DISH_STATIONS.has(view.stations.get(id)?.type);
  return none && (stationIndicator(id, view)?.ring ?? null) === null ? 0 : RING_CLEARANCE;
}

/** Over the pile of `kind` on a station; with a pile of the other kind there too, a little away from that one. */
export function countPoint(id: number, kind: ContainerKind, lift: number): World {
  return (out) => {
    const lookup = sceneLookup();
    if (lookup === null || !lookup.pileTop(id, kind, out)) return false;
    if (lookup.pileTop(id, kind === "plate" ? "bowl" : "plate", pilePoint)) {
      out.x += COUNT_SPREAD * Math.sign(out.x - pilePoint.x);
    }
    out.y += lift;
    return true;
  };
}

/** A label that the scene's projection moves; hidden until it is first placed. */
function Anchored({
  id,
  world,
  centred = false,
  group,
  order,
  place,
  children,
  ...data
}: {
  id: string;
  world: World;
  centred?: boolean;
  /** Labels of one group are moved apart when they would overlap (name tags). */
  group?: string;
  order?: number;
  /** The label is moved to where nothing hides it. */
  place?: Placement;
  children: ReactNode;
  "data-testid"?: string;
  "data-e"?: string;
  "data-space"?: string;
  "data-variant"?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const worldRef = useRef(world);
  useLayoutEffect(() => {
    worldRef.current = world;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    return anchors.register(id, el, (out) => worldRef.current(out), { group, order, place });
  }, [id, group, order, place]);
  return (
    <div
      ref={ref}
      className={cx(styles.anchor, centred && styles.centred)}
      style={HIDDEN}
      {...data}
    >
      {children}
    </div>
  );
}

interface PromptText {
  e: string;
  space: string;
  eText: string;
  spaceText: string;
}
const NO_PROMPT: PromptText = { e: "", space: "", eText: "", spaceText: "" };

function promptTextOf(t: T, runtime: MatchRuntime): PromptText {
  const p = useTargetStore.getState().prompt;
  if (p === null) return NO_PROMPT;
  const label = promptLabel(t, p, runtime.view, runtime.mySlot);
  return {
    e: label.eKey === null ? "" : p.interact.kind,
    space: p.prep ?? "",
    eText: label.eKey === null ? "" : t(label.eKey, label.eParams),
    spaceText: label.spaceKey === null ? "" : t(label.spaceKey),
  };
}

function samePromptText(a: PromptText, b: PromptText): boolean {
  return a.e === b.e && a.space === b.space && a.eText === b.eText && a.spaceText === b.spaceText;
}

/** The prompt over the target: re-rendered only when its words change. */
function PromptTag({ runtime, t }: { runtime: MatchRuntime; t: T }) {
  const stored = useSettings((s) => s.value.keyBindings);
  const [text, setText] = useState(() => promptTextOf(t, runtime));
  const shown = useRef(false);
  const tag = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const update = () => {
      const next = promptTextOf(t, runtime);
      setText((prev) => (samePromptText(prev, next) ? prev : next));
    };
    update();
    const offStore = useTargetStore.subscribe(update);
    const offRuntime = runtime.subscribe({ onApplied: update });
    return () => {
      offStore();
      offRuntime();
    };
  }, [runtime, t]);
  const visible = text.eText !== "" || text.spaceText !== "";
  useLayoutEffect(() => {
    shown.current = visible;
  });

  const world = useCallback<World>(
    (out) => {
      if (!shown.current) return false;
      const target = useTargetStore.getState().prompt?.target ?? null;
      if (target === null) return chefPoint(runtime.mySlot, OVER_CHEF_LIFT)(out);
      if (target.kind === "station") {
        const type = runtime.view.stations.get(target.stationId)?.type;
        return promptPoint(target.stationId, type)(out);
      }
      return false; // nothing lies on the floor
    },
    [runtime],
  );

  // At the target's station, clear of its tile, of the food round it and of the chef who acts on it
  // (above, or below or beside it when that is in the way).
  // With no target the prompt hangs over the chef's own head, so there is nothing of the chef to
  // avoid. Name tags and the rings of carried vessels are kept clear too, or give way.
  const place = useMemo<Placement>(() => {
    const chef = chefPoint(runtime.mySlot, CHEF_MID);
    return {
      ...PROMPT_PLACE,
      avoid: (out) => useTargetStore.getState().prompt?.target != null && chef(out),
      clearance: () => {
        const target = useTargetStore.getState().prompt?.target;
        return target?.kind === "station" ? ringClearance(runtime.view, target.stationId) : 0;
      },
      // The pointer on the prompt's edge: towards the target, wherever the prompt had to go.
      onPlaced: (dx, side) => {
        const el = tag.current;
        if (el === null) return;
        const at = `${Math.round(dx)}px`;
        if (el.style.getPropertyValue("--point") !== at) el.style.setProperty("--point", at);
        if (el.dataset.point !== side) el.dataset.point = side;
      },
    };
  }, [runtime]);
  const bindings = resolveBindings(stored);
  const spaceWord = t("keys.space");
  return (
    <Anchored
      id="prompt"
      world={world}
      place={place}
      data-testid="hud-prompt"
      data-e={text.e}
      data-space={text.space}
    >
      {visible ? (
        <span ref={tag} className={styles.prompt}>
          {text.eText !== "" ? (
            <span className={styles.action}>
              <KeyCap size="small" label={keyLabel(bindings.interact[0], spaceWord)} />
              {text.eText}
            </span>
          ) : null}
          {text.spaceText !== "" ? (
            <span className={styles.action}>
              <KeyCap size="small" label={keyLabel(bindings.prepare[0], spaceWord)} />
              {text.spaceText}
            </span>
          ) : null}
        </span>
      ) : null}
    </Anchored>
  );
}

/** A ring over a station; its value is written by the owner through `els`, never by a render. */
function StationRing({ mark, els }: { mark: RingMark; els: Map<number, SVGSVGElement> }) {
  const { stationId } = mark;
  const ringRef = useCallback(
    (svg: SVGSVGElement | null) => {
      if (svg === null) els.delete(stationId);
      else els.set(stationId, svg);
    },
    [els, stationId],
  );
  return (
    <Anchored
      id={`ring-${stationId}`}
      world={stationPoint(stationId, "ring", 0)}
      centred
      data-testid={`ring-${stationId}`}
      data-variant={mark.variant}
    >
      <ProgressRing variant={mark.variant} size={32} initial={mark.progress} ringRef={ringRef} />
    </Anchored>
  );
}

/** A ring over cookware held by a chef when its contents have cooking progress or are cooked. */
function HeldRing({ mark, els }: { mark: HeldRingMark; els: Map<number, SVGSVGElement> }) {
  const { slot } = mark;
  const ringRef = useCallback(
    (svg: SVGSVGElement | null) => {
      if (svg === null) els.delete(slot);
      else els.set(slot, svg);
    },
    [els, slot],
  );
  return (
    <Anchored
      id={`held-ring-${slot}`}
      world={heldCookwarePoint(slot)}
      centred
      group={HELD_RING_GROUP}
      place={HELD_RING_PLACE}
      data-testid={`held-ring-${slot}`}
      data-variant={mark.variant}
    >
      <ProgressRing
        variant={mark.variant}
        size={RING_SIZE}
        initial={mark.progress}
        ringRef={ringRef}
      />
    </Anchored>
  );
}

/** The green ring of a burning floor tile that is being sprayed, over the tile. */
function FireRing({ mark, els }: { mark: FireRingMark; els: Map<string, SVGSVGElement> }) {
  const { key, x, y } = mark;
  const ringRef = useCallback(
    (svg: SVGSVGElement | null) => {
      if (svg === null) els.delete(key);
      else els.set(key, svg);
    },
    [els, key],
  );
  const world = useCallback<World>(
    (out) => {
      out.set(x + 0.5, FIRE_RING_LIFT, y + 0.5);
      return true;
    },
    [x, y],
  );
  return (
    <Anchored
      id={`fire-ring-${key}`}
      world={world}
      centred
      data-testid={`fire-ring-${key}`}
      data-variant="progress"
    >
      <ProgressRing variant="progress" size={32} initial={mark.progress} ringRef={ringRef} />
    </Anchored>
  );
}

/** Over the middle of one window, or of two that stand together. */
function HandInArrow({ ids, shown }: { ids: readonly number[]; shown: boolean }) {
  // At the window itself the prompt says what to do, in the same place: the arrow makes way.
  const offered = useTargetStore(
    (s) =>
      s.prompt?.interact.kind === "serve" &&
      s.prompt.target?.kind === "station" &&
      ids.includes(s.prompt.target.stationId),
  );
  const world = useCallback<World>(
    (out) => {
      const lookup = sceneLookup();
      if (lookup === null) return false;
      let x = 0;
      let y = 0;
      let z = 0;
      for (const id of ids) {
        if (!lookup.itemAnchor(id, out)) return false;
        x += out.x;
        y += out.y;
        z += out.z;
      }
      out.set(x / ids.length, y / ids.length + HAND_IN_LIFT, z / ids.length);
      return true;
    },
    [ids],
  );
  const visible = shown && !offered;
  return (
    <Anchored
      id={`hand-in-${ids.join("-")}`}
      world={world}
      data-testid="hand-in-arrow"
      data-shown={String(visible)}
    >
      <span className={cx(styles.handIn, visible && styles.handInShown)}>
        <span className={styles.handInPlate}>
          <svg viewBox="0 0 24 24" focusable="false">
            <path d="M8.5 3h7v8.5H21L12 21l-9-9.5h5.5z" />
          </svg>
        </span>
      </span>
    </Anchored>
  );
}

/** The arrows that say where the dish in my hands is wanted: only while a window would take it. */
function HandInArrows({ runtime }: { runtime: MatchRuntime }) {
  const passes = useMemo(() => windowPassesOf(runtime.level.stations), [runtime]);
  const [shown, setShown] = useState(() => canHandIn(runtime.view, runtime.mySlot));
  useEffect(() => {
    const { view, mySlot } = runtime;
    let last: readonly unknown[] = [];
    const update = () => {
      // The view hands out the same object for what did not change: match the dish only when
      // the orders, what the held thing contains (null for empty hands) or my chef's state did.
      const chef = view.players.get(mySlot);
      const held = view.heldBy(mySlot);
      const contents = held === null ? null : view.contentsOf(held.id);
      const next = [view.orders, contents, chef?.flags];
      if (next.every((v, i) => v === last[i])) return;
      last = next;
      setShown(canHandIn(view, mySlot));
    };
    update();
    return runtime.subscribe({ onApplied: update });
  }, [runtime]);
  return passes.map((ids) => <HandInArrow key={ids.join("-")} ids={ids} shown={shown} />);
}

type Transient =
  | { key: number; kind: "bubble"; slot: number; text: "hud.dishRejected" | "hud.needsPlate" }
  | { key: number; kind: "score"; stationId: number; total: number }
  | { key: number; kind: "done"; stationId: number };

/**
 * Filled bread is the one dish a chef can carry to the window without a plate or a bowl: whether
 * the held bread and its filling are a dish of this menu that only lacks the plate.
 */
function holdsDishWithoutPlate(
  view: MatchRuntime["view"],
  slot: number,
  menu: readonly RecipeDef[],
): boolean {
  const held = view.heldBy(slot);
  if (held?.def !== "bread") return false;
  const filling = view.contentsOf(held.id);
  return filling.length > 0 && exactDish("plate", [held, ...filling], menu) !== null;
}

type TagState = "whole" | "leaving" | "gone";

/**
 * My own name tag: whole when play starts for me (a rejoin too), then gone, as the ring under the chef
 * says who I am and the tag would hide what I hold. It is there again for a moment when I come back to
 * the window or my chef to the field.
 */
function useOwnTag(present: boolean): { state: TagState; others: "whole" | "short" } {
  const [state, setState] = useState<TagState>("whole");
  const [others, setOthers] = useState<"whole" | "short">("whole");
  /** Whether my chef has been on the field, and has left it. */
  const been = useRef({ here: false, away: false });
  useEffect(() => {
    if (!present) {
      been.current.away = been.current.here;
      return;
    }
    been.current.here = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const show = (ms: number) => {
      timers.splice(0).forEach(clearTimeout);
      setState("whole");
      timers.push(
        setTimeout(() => setState("leaving"), ms),
        setTimeout(() => setState("gone"), ms + MOTION_MS.base),
      );
    };
    show(been.current.away ? TAG_AGAIN_MS : TAGS_WHOLE_MS);
    const back = () => {
      if (document.visibilityState === "visible") show(TAG_AGAIN_MS);
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      timers.forEach(clearTimeout);
    };
  }, [present]);
  useEffect(() => {
    const timer = setTimeout(() => setOthers("short"), TAGS_WHOLE_MS);
    return () => clearTimeout(timer);
  }, []);
  return { state, others };
}

/** A chef's name tag. Out of sight it stays in the document, but no other label makes room for it. */
function NameTag({ slot, gone, children }: { slot: number; gone: boolean; children: ReactNode }) {
  const world = useMemo<World>(() => {
    const point = chefPoint(slot, NAME_LIFT);
    return (out) => !gone && point(out);
  }, [slot, gone]);
  return (
    <Anchored
      id={`name-${slot}`}
      world={world}
      group={NAME_TAG_GROUP}
      order={slot}
      place={NAME_TAG_PLACE}
    >
      {children}
    </Anchored>
  );
}

/**
 * How many clean dishes of a kind are on a station: as many as are drawn there, so one that is still on
 * its way through the air does not count before it lands.
 */
function DishCount({
  id,
  level,
  stationId,
  kind,
  count,
  on,
}: StackMark & { id: string; level: LevelRuntime; on: "rack" | "stack" }) {
  const t = useT();
  const [drawn, setDrawn] = useState<number | null>(null);
  const place = useMemo(() => countPlace(level, stationId, kind), [level, stationId, kind]);
  const point = countPoint(stationId, kind, COUNT_LIFT[on]);
  return (
    <Anchored
      id={id}
      world={(out) => {
        // Asked every frame; the state changes with the pile only.
        setDrawn(sceneLookup()?.pileCount(stationId, kind) ?? null);
        return point(out);
      }}
      group={COUNT_GROUP}
      place={place}
      data-testid={id}
    >
      <span className={cx(styles.stack, on === "rack" && styles.onRack)}>
        {t("hud.stackCount", { n: drawn ?? count })}
      </span>
    </Anchored>
  );
}

function Labels({ runtime }: { runtime: MatchRuntime }) {
  const t = useT();
  const { compact } = hudLayoutFor(useViewport());
  const view = runtime.view;
  /** Whether my chef is in the match, also while it is knocked out. */
  const [mine, setMine] = useState(() => view.players.has(runtime.mySlot));
  const [slots, setSlots] = useState(() => fieldSlots(view));
  const [rings, setRings] = useState<RingMark[]>(() => ringsOf(view));
  const [heldRings, setHeldRings] = useState<HeldRingMark[]>(() => heldRingsOf(view));
  const [fireRings, setFireRings] = useState<FireRingMark[]>(() => fireRingsOf(view));
  const [stacks, setStacks] = useState<StackMark[]>(() => stacksOf(view));
  const [transients, setTransients] = useState<Transient[]>([]);
  const ringEls = useRef(new Map<number, SVGSVGElement>()).current;
  const heldRingEls = useRef(new Map<number, SVGSVGElement>()).current;
  const fireRingEls = useRef(new Map<string, SVGSVGElement>()).current;

  const tags = useOwnTag(slots.includes(runtime.mySlot));

  useLayoutEffect(() => {
    anchors.setObstacles((add) => {
      const frame = latestFrame();
      if (frame !== null) listObstacles(view, frame.chefs, add);
    });
    return () => anchors.setObstacles(null);
  }, [view]);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let nextKey = 1;
    const add = (made: Transient, ms: number) => {
      setTransients((list) => [...list, made]);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setTransients((list) => list.filter((x) => x.key !== made.key));
      }, ms);
      timers.add(timer);
    };
    const menu = runtime.level.def.menu.map((id) => getRecipe(id));
    const off = runtime.subscribe({
      onApplied: () => {
        setMine(view.players.has(runtime.mySlot));
        const nextSlots = fieldSlots(view);
        setSlots((prev) => (sameSlots(prev, nextSlots) ? prev : nextSlots));
        const nextRings = ringsOf(view);
        setRings((prev) => (sameRingSet(prev, nextRings) ? prev : nextRings));
        for (const r of nextRings) {
          const el = ringEls.get(r.stationId);
          if (el !== undefined) setRingValue(el, r.progress);
        }
        const nextHeldRings = heldRingsOf(view);
        setHeldRings((prev) => (sameHeldRingSet(prev, nextHeldRings) ? prev : nextHeldRings));
        for (const r of nextHeldRings) {
          const el = heldRingEls.get(r.slot);
          if (el !== undefined) setRingValue(el, r.progress);
        }
        const nextFireRings = fireRingsOf(view);
        setFireRings((prev) => (sameFireRingSet(prev, nextFireRings) ? prev : nextFireRings));
        for (const r of nextFireRings) {
          const el = fireRingEls.get(r.key);
          if (el !== undefined) setRingValue(el, r.progress);
        }
        const nextStacks = stacksOf(view);
        setStacks((prev) => (sameStacks(prev, nextStacks) ? prev : nextStacks));
      },
      onEvents: (events) => {
        for (const e of events) {
          if (e.e === "dishRejected") {
            const text = "hud.dishRejected";
            add({ key: nextKey++, kind: "bubble", slot: e.slot, text }, BUBBLE_MS);
          } else if (e.e === "interactRejected") {
            if (e.reason !== "nothing_to_serve" || !holdsDishWithoutPlate(view, e.slot, menu))
              continue;
            add(
              { key: nextKey++, kind: "bubble", slot: e.slot, text: "hud.needsPlate" },
              BUBBLE_MS,
            );
          } else if (e.e === "orderServed") {
            const stationId = servingWindowNear(view, e.slot);
            if (stationId !== null) {
              add({ key: nextKey++, kind: "score", stationId, total: e.total }, SCORE_POP_MS);
            }
          } else if (e.e === "chopDone" || e.e === "cookDone") {
            const stationId = stationOfItem(view, e.itemId);
            if (stationId !== null) add({ key: nextKey++, kind: "done", stationId }, DONE_RING_MS);
          }
        }
      },
    });
    return () => {
      off();
      for (const timer of timers) clearTimeout(timer);
    };
  }, [runtime, view, ringEls, heldRingEls, fireRingEls]);

  // A spectator or a removed local player sees nothing.
  if (!mine) return null;

  // Assumes the suffix follows the name ("{name} (you)" / "{name} (bạn)"), true for both shipped
  // languages. "(you)" / "(bạn)" is what "{name} (you)" adds after the name; it never shrinks.
  const youSuffix = t("hud.nameTagYou", { name: "" }).trim();
  const names = new Map(runtime.start.players.map((p) => [p.slot, p.displayName]));
  return (
    <>
      <HandInArrows runtime={runtime} />
      {slots.map((slot) => {
        const name = names.get(slot) ?? "";
        const own = slot === runtime.mySlot;
        return (
          <NameTag key={`name-${slot}`} slot={slot} gone={own && tags.state === "gone"}>
            <Badge
              variant="slot"
              slot={slot}
              className={cx(
                styles.nametag,
                compact && styles.nametagCompact,
                own && styles.nametagOwn,
                own && tags.state !== "whole" && styles.nametagLeaving,
                !own && tags.others === "short" && styles.nametagShort,
              )}
              upper={false}
              data-testid={`nametag-${slot}`}
            >
              <span className={styles.nametagText} title={name}>
                {name}
              </span>
              {own ? (
                <>
                  {" "}
                  <span className={styles.nametagSuffix}>{youSuffix}</span>
                </>
              ) : null}
            </Badge>
          </NameTag>
        );
      })}
      <PromptTag runtime={runtime} t={t} />
      {rings.map((mark) => (
        <StationRing key={`${mark.stationId}:${mark.variant}`} mark={mark} els={ringEls} />
      ))}
      {heldRings.map((mark) => (
        <HeldRing key={`${mark.slot}:${mark.variant}`} mark={mark} els={heldRingEls} />
      ))}
      {fireRings.map((mark) => (
        <FireRing key={mark.key} mark={mark} els={fireRingEls} />
      ))}
      {stacks.map(({ stationId, kind, count }) => {
        const on = view.stations.get(stationId)?.type === "dish-rack" ? "rack" : "stack";
        const id = `${on}-${stationId}-${kind}`;
        return (
          <DishCount
            key={id}
            id={id}
            level={runtime.level}
            stationId={stationId}
            kind={kind}
            count={count}
            on={on}
          />
        );
      })}
      {transients.map((x) => {
        const id = `fx-${x.key}`;
        if (x.kind === "bubble") {
          return (
            <Anchored
              key={id}
              id={id}
              world={chefPoint(x.slot, OVER_CHEF_LIFT)}
              place={BUBBLE_PLACE}
              data-testid={`bubble-${x.slot}`}
            >
              <span className={styles.bubble}>{t(x.text)}</span>
            </Anchored>
          );
        }
        if (x.kind === "score") {
          return (
            <Anchored
              key={id}
              id={id}
              world={stationPoint(x.stationId, "ring", 0)}
              data-testid="score-pop"
            >
              <span className={styles.pop}>{t("hud.points", { n: x.total })}</span>
            </Anchored>
          );
        }
        return (
          <Anchored
            key={id}
            id={id}
            world={stationPoint(x.stationId, "ring", 0)}
            centred
            data-testid={`done-${x.stationId}`}
          >
            <ProgressRing variant="done" size={32} />
          </Anchored>
        );
      })}
    </>
  );
}

/**
 * The DOM labels anchored in the 3D world: chef name tags, the action prompt over the target,
 * progress rings, stack counts and the short-lived event labels. Positions are written by the
 * scene's projection (scene/anchors.ts) every frame, never through React. Nothing is shown outside
 * play (countdown, results) or without a chef of mine; a new match generation starts afresh. The
 * layer never takes the pointer or the keyboard.
 */
export function WorldLabels(): JSX.Element {
  const runtime = useRuntimeHolder((s) => s.runtime);
  const generation = useRuntimeHolder((s) => s.generation);
  const playing = useMatchHud((s) => s.phase === "playing");
  const show = runtime !== null && playing && runtime.mySlot >= 0;
  // The labels grow with the HUD. They are sized, not zoomed: the scene measures them.
  const { scale } = hudLayoutFor(useViewport());
  return (
    <div
      className={cx("kc-px", styles.root)}
      data-testid="world-labels"
      aria-hidden="true"
      style={{ pointerEvents: "none", "--kc-unit": `${16 * scale}px` } as CSSProperties}
    >
      {show ? <Labels key={generation} runtime={runtime} /> : null}
    </div>
  );
}
