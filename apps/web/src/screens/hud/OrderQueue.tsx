import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { OrderView } from "../../game/entityView";
import { useT } from "../../i18n/useT";
import { latestFrame, subscribeFrame } from "../../scene/frameBus";
import { useMatchHud } from "../../state/matchHud";
import { CARD_GAP, HUD_CARD, visibleOrderCount, type Viewport } from "../../ui/hudLayout";
import { Glide } from "../../ui/motion";
import { OrderCard, setOrderBar } from "../../ui/OrderCard";
import { MOTION_MS } from "../../ui/theme";
import styles from "./Hud.module.css";
import { buildOrderCardData } from "./orderCardData";
import { orderFraction } from "./hudEvents";

export type OrderMark = "served" | "expired";
/** Orders the events said were served or ran out, by id. */
export type OrderMarks = ReadonlyMap<number, OrderMark>;

/** How long such a card stays in the queue: the time its exit takes (OrderCard.module.css). */
export const ORDER_LEAVE_MS: Readonly<Record<OrderMark, number>> = {
  served: 300,
  expired: MOTION_MS.base,
};
/** How long a removed order is remembered while its event may still arrive. */
const REMEMBER_MS = 2000;
/** From one card's place on the rail to the next, in the rail's own pixels. */
const STEP = HUD_CARD.width + CARD_GAP;

interface Gone {
  order: OrderView;
  /** The cards that stood before it, first to last: it keeps its place after the last one left. */
  before: readonly number[];
  /** The time that was left on the card's bar when it left (0..1). */
  left: number;
  at: number;
}

interface Exits {
  orders: readonly OrderView[];
  marks: OrderMarks;
  /** Served or run out, still on the rail; in rail order for those that left together. */
  leaving: readonly Gone[];
  /** Left without a word so far. */
  removed: readonly Gone[];
}

/** The rail: the live orders, and each leaving card where it stood among them. */
function onRail(
  orders: readonly OrderView[],
  leaving: readonly Gone[],
): { order: OrderView; ghost: Gone | null }[] {
  const list: { order: OrderView; ghost: Gone | null }[] = orders.map((order) => ({
    order,
    ghost: null,
  }));
  for (const ghost of leaving) {
    if (list.some((c) => c.order.id === ghost.order.id)) continue;
    let at = 0;
    for (const id of ghost.before) at = Math.max(at, list.findIndex((c) => c.order.id === id) + 1);
    list.splice(at, 0, { order: ghost.order, ghost });
  }
  return list;
}

/** What is on its way out after the orders or the marks changed. */
function nextExits(old: Exits, orders: readonly OrderView[], marks: OrderMarks): Exits {
  const now = Date.now();
  const ids = new Set(orders.map((o) => o.id));
  const tick = latestFrame()?.serverTick;
  const rail = onRail(old.orders, old.leaving).map((c) => c.order);
  const gone = rail.flatMap((order, i): Gone[] =>
    ids.has(order.id) || old.leaving.some((l) => l.order.id === order.id)
      ? []
      : [
          {
            order,
            before: rail.slice(0, i).map((o) => o.id),
            left: tick === undefined ? 1 : orderFraction(order, tick),
            at: now,
          },
        ],
  );
  const known = [...old.removed.filter((r) => now - r.at <= REMEMBER_MS), ...gone];
  return {
    orders,
    marks,
    leaving: [
      ...old.leaving.filter((l) => !ids.has(l.order.id)),
      // An event may also arrive after its order has left the list.
      ...known.filter((r) => marks.has(r.order.id)),
    ],
    removed: known.filter((r) => !marks.has(r.order.id)),
  };
}

/** Lets the cards slide to their new places when the queue closes up; a new card waits for them. */
function useClosingUp(rail: readonly number[]) {
  const slots = useRef(new Map<number, HTMLDivElement>());
  const places = useRef(new Map<number, { index: number; glide: Glide }>());
  useLayoutEffect(() => {
    const next = new Map<number, { index: number; glide: Glide }>();
    let wait = 0;
    rail.forEach((id, index) => {
      const el = slots.current.get(id);
      if (!el) return;
      const old = places.current.get(id);
      const glide = old?.glide ?? new Glide("X");
      if (old && old.index !== index) glide.move(el, (old.index - index) * STEP);
      // In the last third of a slide the card is all but there: the new one need not wait for that.
      if (!old && wait > 0) el.style.setProperty("--arrive-delay", `${Math.round(wait)}ms`);
      wait = Math.max(wait, glide.msLeft() - MOTION_MS.base / 3);
      next.set(id, { index, glide });
    });
    places.current = next;
  }, [rail.join()]);
  return (id: number) => (el: HTMLDivElement | null) => {
    if (el) slots.current.set(id, el);
    else slots.current.delete(id);
  };
}

/**
 * The order cards, oldest first. The list re-renders only when the orders change; the bars are
 * written straight into the DOM from the frame bus. A card that left because it was served or ran
 * out keeps its place for ORDER_LEAVE_MS (removed by our own timer, never `animationend`, which does
 * not fire under reduced motion); then the others close up.
 */
export function OrderQueue({ marks, viewport }: { marks: OrderMarks; viewport?: Viewport }) {
  const t = useT();
  const orders = useMatchHud((s) => s.orders);
  // Worked out while rendering, not in an effect: a leaving card is never off the rail for a frame.
  const [exits, setExits] = useState<Exits>({ orders, marks, leaving: [], removed: [] });
  if (exits.orders !== orders || exits.marks !== marks) setExits(nextExits(exits, orders, marks));
  const { leaving } = exits;
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const bars = useRef(new Map<number, HTMLDivElement>());
  const current = useRef(orders);
  current.current = orders;

  useEffect(() => {
    for (const { order } of leaving) {
      if (timers.current.has(order.id)) continue;
      const remove = () => {
        timers.current.delete(order.id);
        setExits((e) => ({ ...e, leaving: e.leaving.filter((l) => l.order.id !== order.id) }));
      };
      const ms = ORDER_LEAVE_MS[marks.get(order.id) ?? "served"];
      timers.current.set(order.id, setTimeout(remove, ms));
    }
  }, [leaving, marks]);
  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const timer of map.values()) clearTimeout(timer);
      map.clear();
    };
  }, []);

  // Per-frame bars: direct DOM writes, no React.
  const writeBars = useCallback((serverTick: number) => {
    for (const order of current.current) {
      const el = bars.current.get(order.id);
      if (el) setOrderBar(el, orderFraction(order, serverTick));
    }
  }, []);
  useEffect(() => subscribeFrame((f) => writeBars(f.serverTick)), [writeBars]);
  // A card that appears between frames starts at the right width, not full.
  useEffect(() => {
    const f = latestFrame();
    if (f) writeBars(f.serverTick);
  }, [orders, writeBars]);

  const shown = useMemo(() => onRail(orders, leaving), [orders, leaving]);

  // Cards that would run under the cluster are cut, newest first: the oldest order is the most urgent.
  // A card on its way out never costs a live one its place: it goes at once where there is no room.
  const fits = (list: readonly unknown[]) =>
    !viewport || visibleOrderCount(list.length, viewport) === list.length;
  const cards = fits(shown) ? shown : shown.filter((c) => c.ghost === null);
  const count = viewport ? visibleOrderCount(cards.length, viewport) : cards.length;
  const cut = cards.length - count;
  const slotOf = useClosingUp(cards.slice(0, count).map((c) => c.order.id));

  return (
    <div
      className={styles.orders}
      data-testid="hud-orders"
      role="list"
      aria-label={t("hud.orders")}
    >
      {cards.length === 0 ? <p className={styles.noOrders}>{t("hud.noOrders")}</p> : null}
      {cards.slice(0, count).map(({ order, ghost }) => (
        <div key={order.id} ref={slotOf(order.id)} role="listitem" className={styles.orderSlot}>
          <OrderCard
            order={buildOrderCardData(t, order)}
            status={marks.get(order.id) ?? "active"}
            barRef={
              ghost !== null
                ? // No frame writes to the bar of a leaving card any more.
                  (el) => {
                    if (el) setOrderBar(el, marks.get(order.id) === "expired" ? 0 : ghost.left);
                  }
                : (el) => {
                    if (el) bars.current.set(order.id, el);
                    else bars.current.delete(order.id);
                  }
            }
            testId={`hud-order-${order.id}`}
          />
        </div>
      ))}
      {cut > 0 ? (
        <span
          className={styles.more}
          data-testid="hud-orders-more"
          role="listitem"
          aria-label={t("hud.moreOrders", { n: cut })}
        >
          +{cut}
        </span>
      ) : null}
    </div>
  );
}
