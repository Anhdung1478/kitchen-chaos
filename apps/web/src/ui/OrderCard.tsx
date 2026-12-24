import type { ReactNode, Ref } from "react";
import { ComponentCells, type ComponentCell } from "./ComponentCells";
import { cx } from "./cx";
import styles from "./OrderCard.module.css";

export interface OrderCardData {
  id: number;
  recipeId: string;
  title: string;
  /** The card's accessible name: the dish and its ingredients. The title alone without it. */
  label?: string;
  container: "bowl" | "plate";
  /** The picture of the dish (or what stands in for it until the pictures have loaded). */
  icon?: ReactNode;
  components: readonly ComponentCell[];
}

/** From this many characters a name needs more width than it has in a small window. */
const LONG_NAME = 22;

const BAR_CLASSES = ["ok", "warn", "danger", "urgent"] as const;

/**
 * Sets the timer bar width, colour tier and urgency. Direct DOM writes, only when something changed:
 * safe to call every frame. Writes `data-tier` (ok | warn | danger) and `data-urgent` for styling,
 * and the class names ok / warn / danger / urgent for the HUD.
 */
export function setOrderBar(el: HTMLDivElement, fractionLeft: number): void {
  const f = Number.isFinite(fractionLeft) ? Math.min(1, Math.max(0, fractionLeft)) : 0;
  const width = `${Math.round(f * 1000) / 10}%`;
  if (el.style.width !== width) el.style.width = width;
  const tier = f > 2 / 3 ? "ok" : f > 1 / 3 ? "warn" : "danger";
  const urgent = tier === "danger";
  if (el.dataset.tier !== tier) el.dataset.tier = tier;
  if (urgent) {
    if (el.dataset.urgent !== "true") el.dataset.urgent = "true";
  } else if (el.hasAttribute("data-urgent")) {
    el.removeAttribute("data-urgent");
  }
  for (const name of BAR_CLASSES) {
    const want = name === tier || (name === "urgent" && urgent);
    if (el.classList.contains(name) !== want) el.classList.toggle(name, want);
  }
}

/**
 * A HUD order card: a paper ticket on the rail. It shows the dish and its name, what to fetch for it
 * and what to do with that, and how much time is left. The `served` and `expired` states animate out by CSS, but the HUD must remove
 * the card with its own timer: do not rely on `animationend` (it never fires under reduced motion).
 */
export function OrderCard({
  order,
  status = "active",
  barRef,
  testId,
}: {
  order: OrderCardData;
  status?: "active" | "served" | "expired";
  barRef?: Ref<HTMLDivElement>;
  testId?: string;
}) {
  return (
    <div
      className={cx(
        styles.card,
        status === "served" && styles.served,
        status === "expired" && styles.expired,
      )}
      role="group"
      aria-label={order.label ?? order.title}
      data-status={status}
      data-order-id={order.id}
      data-recipe={order.recipeId}
      data-container={order.container}
      data-long={order.title.length >= LONG_NAME || undefined}
      data-testid={testId}
    >
      <span className={styles.paper} aria-hidden="true" />
      <div className={styles.head}>
        {/* The name beside it says which dish it is: the picture is not read as well. */}
        <span className={styles.dish} aria-hidden="true">
          {order.icon}
        </span>
        {/* The card's label already says the dish and the ingredients: hidden here, read once. */}
        <span className={styles.title} aria-hidden={order.label ? true : undefined}>
          {order.title}
        </span>
      </div>
      <ComponentCells
        className={styles.components}
        components={order.components}
        picturesHidden={order.label !== undefined}
        tooltip
        ticket
      />
      <div className={styles.track}>
        <div
          ref={barRef}
          className={cx(styles.fill, "ok")}
          style={{ width: "100%" }}
          data-tier="ok"
        />
      </div>
    </div>
  );
}
