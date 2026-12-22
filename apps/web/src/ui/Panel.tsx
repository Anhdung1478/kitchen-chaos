import type { ReactNode } from "react";
import { cx } from "./cx";
import { Heading } from "./Heading";
import styles from "./Panel.module.css";

/**
 * The plate every group of a screen sits on. `cream` is the plain plate; `ornate` adds the inner
 * line and the brass corners, for the one plate of a screen that matters; `quiet` is a strip that
 * only holds controls; `hud` lies over the match; `well` is the jade cell a picture or a value sits
 * in. Plates are never nested: inside one, use headings, rows and wells.
 */
export function Panel({
  variant = "cream",
  title,
  padding = "md",
  children,
  className,
  "data-testid": testId,
}: {
  variant?: "cream" | "ornate" | "quiet" | "well" | "hud";
  title?: string;
  padding?: "sm" | "md" | "lg";
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <section
      className={cx(styles.panel, styles[variant], styles[`pad-${padding}`], className)}
      data-plate=""
      data-testid={testId}
    >
      {title ? <Heading className={styles.title}>{title}</Heading> : null}
      {children}
    </section>
  );
}
