import type { ComponentProps, ReactNode } from "react";
import { useT } from "../i18n/useT";
import { Backdrop } from "./Backdrop";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import styles from "./ScreenFrame.module.css";

/** Screen layout: a kitchen behind it, an optional back button, the title, then the content at a fixed width. */
export function ScreenFrame({
  title,
  onBack,
  width = "medium",
  fill = false,
  className,
  chapter,
  bar,
  children,
}: {
  title: string;
  onBack?: () => void;
  width?: "narrow" | "medium" | "wide";
  /** Pin the frame to the page height and make the content a full-height flex column, so a child panel can scroll inside it. */
  fill?: boolean;
  /** For a screen that tightens its own frame (padding, gap) in a short window. */
  className?: string;
  /** The kitchen behind the screen; without one, the brand picture. */
  chapter?: ComponentProps<typeof Backdrop>["chapter"];
  /** What stands beside the title, in the same row. */
  bar?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <main className={cx(styles.frame, styles[width], fill && styles.fill, className)}>
      <Backdrop chapter={chapter} />
      <header className={styles.header}>
        {onBack ? (
          <IconButton
            icon="back"
            label={t("common.back")}
            onClick={onBack}
            data-testid="nav-back"
          />
        ) : null}
        <h1 className={styles.title}>{title}</h1>
        {bar}
      </header>
      <div className={styles.content}>{children}</div>
    </main>
  );
}
