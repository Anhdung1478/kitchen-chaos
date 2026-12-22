import type { ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Heading.module.css";

/**
 * The heading of a group: small spaced capitals, a brass bead and a line that fades, like a string
 * of lights. It never sits in a box. `center` puts the bead and the line on both sides.
 */
export function Heading({
  level = 2,
  center = false,
  id,
  className,
  children,
  "data-testid": testId,
}: {
  level?: 1 | 2 | 3 | 4;
  center?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
  "data-testid"?: string;
}) {
  const Tag = `h${level}` as const;
  return (
    <Tag
      id={id}
      className={cx(styles.head, center && styles.center, className)}
      data-testid={testId}
    >
      {children}
    </Tag>
  );
}
