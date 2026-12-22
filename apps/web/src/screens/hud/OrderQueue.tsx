import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OrderView } from "../../game/entityView";
import { useT } from "../../i18n/useT";
import { latestFrame, subscribeFrame } from "../../scene/frameBus";
import { useMatchHud } from "../../state/matchHud";
import { visibleOrderCount, type Viewport } from "../../ui/hudLayout";
import { OrderCard, setOrderBar } from "../../ui/OrderCard";
import styles from "./Hud.module.css";
import { buildOrderCardData } from "./orderCardData";
import { orderFraction } from "./hudEvents";

/** How long a served or expired card stays in the queue, playing its exit animation. */
export const ORDER_LEAVE_MS = 600;
/** How long a removed order is remembered while its event may still arrive. */
const REMEMBER_MS = 2000;

export type OrderMark = "served" | "expired";
/** Orders the events said were served or ran out, by id. */
export type OrderMarks = ReadonlyMap<number, OrderMark>;

interface Leaving {
  order: OrderView;
  index: number;
  /** The time that was left on the card's bar when it left (0..1). */
  left: number;
}

/**
 * The order cards, oldest first. The list re-renders only when the orders change; the bars are
 * written straight into the DOM from the frame bus. A card that left because it was served or ran
 * out stays for ORDER_LEAVE_MS (removed by our own timer, never `animationend`, which does not fire
 * under reduced motion).
 */
export function OrderQueue({ marks, viewport }: { marks: OrderMarks; viewport?: Viewport }) {
  const t = useT();
  const orders = useMatchHud((s) => s.orders);
  const [leaving, setLeaving] = useState<readonly Leaving[]>([]);
  const previous = useRef<readonly OrderView[]>(orders);
  const removed = useRef(new Map<number, Leaving & { at: number }>());
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const bars = useRef(new Map<number, HTMLDivElement>());
  const current = useRef(orders);
  current.current = orders;

  const keep = useCallback((id: number, entry: Leaving) => {
    setLeaving((list) => [...list.filter((l) => l.order.id !== id), entry]);
    clearTimeout(timers.current.get(id));
    timers.current.set(
      id,
      setTimeout(() => {
        timers.current.delete(id);
        setLeaving((list) => list.filter((l) => l.order.id !== id));
      }, ORDER_LEAVE_MS),
    );
  }, []);

  // The list changed: note which orders left.
  useEffect(() => {
    const before = previous.current;
    previous.current = orders;
    const now = Date.now();
    for (const [id, r] of removed.current) {
      if (now - r.at > REMEMBER_MS) removed.current.delete(id);
    }
    const ids = new Set(orders.map((o) => o.id));
    const tick = latestFrame()?.serverTick;
    before.forEach((order, index) => {
      if (ids.has(order.id)) return;
      const left = tick === undefined ? 1 : orderFraction(order, tick);
      if (marks.has(order.id)) keep(order.id, { order, index, left });
      else removed.current.set(order.id, { order, index, left, at: now });
    });
    // Only the list matters here; a newer mark is handled by the next effect.
  }, [orders]);

  // An event arrived after its order had already left the list.
  useEffect(() => {
    for (const id of marks.keys()) {
      const r = removed.current.get(id);
      if (!r) continue;
      removed.current.delete(id);
      keep(id, r);
    }
  }, [marks, keep]);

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

  const shown = useMemo(() => {
    const live = new Set(orders.map((o) => o.id));
    const list: { order: OrderView; ghost: Leaving | null }[] = orders.map((order) => ({
      order,
      ghost: null,
    }));
    for (const l of [...leaving].sort((a, b) => a.index - b.index)) {
      if (live.has(l.order.id)) continue;
      list.splice(Math.min(l.index, list.length), 0, { order: l.order, ghost: l });
    }
    return list;
  }, [orders, leaving]);

  // Cards that would run under the cluster are cut, newest first: the oldest order is the most urgent.
  // A card on its way out never costs a live one its place: it goes at once where there is no room.
  const fits = (list: readonly unknown[]) =>
    !viewport || visibleOrderCount(list.length, viewport) === list.length;
  const cards = fits(shown) ? shown : shown.filter((c) => c.ghost === null);
  const count = viewport ? visibleOrderCount(cards.length, viewport) : cards.length;
  const cut = cards.length - count;

  return (
    <div
      className={styles.orders}
      data-testid="hud-orders"
      role="list"
      aria-label={t("hud.orders")}
    >
      {cards.length === 0 ? <p className={styles.noOrders}>{t("hud.noOrders")}</p> : null}
      {cards.slice(0, count).map(({ order, ghost }) => (
        <div key={order.id} role="listitem" className={styles.orderSlot}>
          <OrderCard
            order={buildOrderCardData(t, order)}
            status={marks.get(order.id) ?? "active"}
            barRef={
              ghost !== null
                ? // A leaving card is a new element with a full bar, and no frame writes to it any more.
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
