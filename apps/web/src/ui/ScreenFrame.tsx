import type { ReactNode } from "react";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import styles from "./ScreenFrame.module.css";

/** Screen layout: an optional back button, the title, then the content at a fixed width. */
export function ScreenFrame({
  title,
  onBack,
  width = "medium",
  children,
}: {
  title: string;
  onBack?: () => void;
  width?: "narrow" | "medium" | "wide";
  children: ReactNode;
}) {
  const t = useT();
  return (
    <main className={cx(styles.frame, styles[width])}>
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
      </header>
      <div className={styles.content}>{children}</div>
    </main>
  );
}
