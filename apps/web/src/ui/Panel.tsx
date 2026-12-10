import type { ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Panel.module.css";

export function Panel({
  variant = "cream",
  title,
  padding = "md",
  children,
  className,
  "data-testid": testId,
}: {
  variant?: "cream" | "well" | "hud";
  title?: string;
  padding?: "sm" | "md" | "lg";
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <section
      className={cx(styles.panel, styles[variant], styles[`pad-${padding}`], className)}
      data-testid={testId}
    >
      {title ? <h2 className={styles.ribbon}>{title}</h2> : null}
      {children}
    </section>
  );
}
