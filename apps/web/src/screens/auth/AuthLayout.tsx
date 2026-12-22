import type { ReactNode } from "react";
import { useT } from "../../i18n/useT";
import { Backdrop, Heading, LanguageSwitch, Panel } from "../../ui";
import styles from "./AuthLayout.module.css";

/**
 * The frame of the login, register and password reset screens: the logo and the screen's greeting
 * over one narrow plate, on a kitchen. It is placed from the top, so a plate that grows moves nothing
 * above it.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <main className={styles.page}>
      <Backdrop ground="top" />
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <h1 className={styles.logo}>{t("common.appName")}</h1>
      <Heading center className={styles.greeting}>
        {title}
      </Heading>
      <Panel variant="ornate" padding="lg" className={styles.panel}>
        <p className={styles.subtitle}>{subtitle}</p>
        {children}
      </Panel>
    </main>
  );
}
