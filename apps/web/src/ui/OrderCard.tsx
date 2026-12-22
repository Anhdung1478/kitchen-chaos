import type { CSSProperties, ReactNode, Ref } from "react";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import { componentRow } from "./hudLayout";
import { Icon, type IconName } from "./icons";
import styles from "./OrderCard.module.css";

export interface OrderCardData {
  id: number;
  recipeId: string;
  title: string;
  /** The card's accessible name: the dish and its ingredients. The title alone without it. */
  label?: string;
  icon: ReactNode;
  components: readonly {
    key: string;
    /** Carries the accessible name, which must include what `name` and `steps` say. */
    icon: ReactNode;
    state: "raw" | "chopped" | "cooked";
    method: "boil" | "fry" | "grill" | "steam" | null;
    /** The hover tooltip: the ingredient (and what it becomes) and how to prepare it. */
    name?: string;
    steps?: string;
  }[];
}

export const METHOD_ICON: Record<"boil" | "fry" | "grill" | "steam", IconName> = {
  boil: "pot",
  fry: "pan",
  grill: "grill",
  steam: "steamer",
};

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
 * A HUD order card. The `served` and `expired` states animate out by CSS, but the HUD must remove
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
  const t = useT();
  const row = componentRow(order.components.length);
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
      data-testid={testId}
    >
      <div className={styles.head}>
        <span className={styles.icon} aria-hidden="true">
          {order.icon}
        </span>
        {/* The card's label already says the dish and the ingredients: hidden here, read once. */}
        <span className={styles.title} aria-hidden={order.label ? true : undefined}>
          {order.title}
        </span>
      </div>
      <ul
        className={styles.components}
        style={
          {
            "--cell": `${row.cell}px`,
            "--cell-gap": `${row.gap}px`,
          } as CSSProperties
        }
      >
        {order.components.map((c, i) => (
          <li
            key={c.key}
            className={styles.component}
            style={{ "--cell-index": i } as CSSProperties}
            data-state={c.state}
          >
            <span className={styles.picture} aria-hidden={order.label ? true : undefined}>
              {c.icon}
            </span>
            <span className={styles.badges}>
              {c.state !== "raw" ? (
                <span className={styles.state}>
                  <Icon
                    name={c.state === "chopped" ? "knife" : "flame"}
                    size={11}
                    title={t(`stateAdj.${c.state}`)}
                  />
                </span>
              ) : null}
              {c.method ? (
                <span className={styles.method}>
                  <Icon name={METHOD_ICON[c.method]} size={11} title={t(`method.${c.method}`)} />
                </span>
              ) : null}
            </span>
            {c.name || c.steps ? (
              // For the pointer only: the icon's own name already says all of this.
              <span className={styles.tooltip} aria-hidden="true">
                {c.name ? <span className={styles.tooltipName}>{c.name}</span> : null}
                {c.steps ? <span className={styles.tooltipStep}>{c.steps}</span> : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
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
