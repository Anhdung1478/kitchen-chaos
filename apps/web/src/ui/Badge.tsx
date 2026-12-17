import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";
import styles from "./Badge.module.css";

const SLOT_COLOURS = ["coral", "sky", "lime", "sun"] as const;

export function Badge({
  variant = "neutral",
  slot,
  children,
  className,
  upper = true,
  "data-testid": testId,
}: {
  variant?: "neutral" | "success" | "warning" | "danger" | "slot" | "personalBest";
  slot?: number;
  children: ReactNode;
  className?: string;
  /** English text is upper-cased (kc-upper); a player-typed name is shown as typed. */
  upper?: boolean;
  "data-testid"?: string;
}) {
  const colour = variant === "slot" ? SLOT_COLOURS[slot ?? 0] : undefined;
  const style = colour
    ? ({ "--kc-badge-bg": `var(--kc-slot-${colour})` } as CSSProperties)
    : undefined;
  return (
    <span
      className={cx(styles.badge, styles[variant], upper && "kc-upper", className)}
      style={style}
      data-testid={testId}
    >
      {variant === "personalBest" ? <Icon name="star" size={14} /> : null}
      {children}
    </span>
  );
}
