import type { ReactNode, Ref } from "react";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import styles from "./OrderCard.module.css";

export interface OrderCardData {
  id: number;
  recipeId: string;
  title: string;
  icon: ReactNode;
  components: readonly {
    key: string;
    icon: ReactNode;
    state: "raw" | "chopped" | "cooked";
    method: "boil" | "fry" | "grill" | "steam" | null;
  }[];
}

const METHOD_ICON: Record<"boil" | "fry" | "grill" | "steam", IconName> = {
  boil: "pot",
  fry: "pan",
  grill: "grill",
  steam: "steamer",
};

const BAR_CLASSES = ["ok", "warn", "danger", "urgent"] as const;

/** Sets the timer bar width and colour class. Direct DOM writes: safe to call every frame. */
export function setOrderBar(el: HTMLDivElement, fractionLeft: number): void {
  const f = Number.isFinite(fractionLeft) ? Math.min(1, Math.max(0, fractionLeft)) : 0;
  const width = `${Math.round(f * 1000) / 10}%`;
  if (el.style.width !== width) el.style.width = width;
  const wanted: readonly string[] =
    f > 2 / 3 ? ["ok"] : f > 1 / 3 ? ["warn"] : ["danger", "urgent"];
  for (const name of BAR_CLASSES) {
    const has = el.classList.contains(name);
    const want = wanted.includes(name);
    if (has !== want) el.classList.toggle(name, want);
  }
}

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
  return (
    <article
      className={cx(
        styles.card,
        status === "served" && styles.served,
        status === "expired" && styles.expired,
      )}
      aria-label={order.title}
      data-status={status}
      data-order-id={order.id}
      data-recipe={order.recipeId}
      data-testid={testId}
    >
      <div className={styles.head}>
        <span className={styles.icon} aria-hidden="true">
          {order.icon}
        </span>
        <span className={styles.title}>{order.title}</span>
      </div>
      <ul className={styles.components}>
        {order.components.map((c) => (
          <li key={c.key} className={styles.component} data-state={c.state}>
            {c.icon}
            {c.state !== "raw" ? (
              <span className={styles.state}>
                <Icon
                  name={c.state === "chopped" ? "knife" : "flame"}
                  size={10}
                  title={t(`stateAdj.${c.state}`)}
                />
              </span>
            ) : null}
            {c.method ? (
              <span className={styles.method}>
                <Icon name={METHOD_ICON[c.method]} size={10} title={t(`method.${c.method}`)} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <div className={styles.track}>
        <div ref={barRef} className={cx(styles.fill, "ok")} style={{ width: "100%" }} />
      </div>
    </article>
  );
}
