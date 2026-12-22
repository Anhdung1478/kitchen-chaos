import type { ReactNode } from "react";
import { useT } from "../../i18n/useT";
import { LanguageSwitch, Panel } from "../../ui";
import { cx } from "../../ui/cx";
import styles from "./AuthLayout.module.css";

/** The frame of the login and register screens: logo, a narrow panel and the language switch. */
export function AuthLayout({
  title,
  subtitle,
  anchored = false,
  children,
}: {
  title: string;
  subtitle: string;
  /** Placed from the top instead of centred, so a panel that grows moves nothing above it. */
  anchored?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <main className={cx(styles.page, anchored && styles.anchored)}>
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <h1 className={styles.logo}>{t("common.appName")}</h1>
      <Panel title={title} padding="lg" className={styles.panel}>
        <p className={styles.subtitle}>{subtitle}</p>
        {children}
      </Panel>
    </main>
  );
}
