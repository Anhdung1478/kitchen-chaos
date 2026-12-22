import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";
import styles from "./Badge.module.css";

const SLOT_COLOURS = ["coral", "sky", "lime", "sun"] as const;

/** A small status: coloured text with a dot (a star for a personal best). It has no box. */
export function Badge({
  variant = "neutral",
  slot,
  children,
  className,
  upper = false,
  "data-testid": testId,
}: {
  variant?: "neutral" | "success" | "warning" | "danger" | "slot" | "personalBest";
  slot?: number;
  children: ReactNode;
  className?: string;
  /** Capitals, for a label; a status, a sentence or a name is shown as written. */
  upper?: boolean;
  "data-testid"?: string;
}) {
  const colour = variant === "slot" ? SLOT_COLOURS[slot ?? 0] : undefined;
  const style = colour
    ? ({ "--kc-badge-mark": `var(--kc-slot-${colour})` } as CSSProperties)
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
