import { useRef, type ReactNode } from "react";
import { Outlet } from "react-router";
import { useHandover } from "../../app/handover";
import { useT } from "../../i18n/useT";
import { Backdrop, Heading, LanguageSwitch, Panel } from "../../ui";
import styles from "./AuthLayout.module.css";

/**
 * What the login, register and password reset screens share, and what stays when one follows another:
 * the kitchen, the language switch and the logo. The screen itself (`AuthLayout`) is under them. It is
 * placed from the top, so a plate that grows moves nothing above it.
 */
export function AuthFrame() {
  const t = useT();
  const screen = useRef<HTMLDivElement>(null);
  useHandover(screen, "part");
  return (
    <main className={styles.page}>
      <Backdrop ground="top" />
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <h1 className={styles.logo}>{t("common.appName")}</h1>
      <div ref={screen} className={styles.screen}>
        <Outlet />
      </div>
    </main>
  );
}

/** One of those screens: its greeting over one narrow plate. */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.column}>
      <Heading center className={styles.greeting}>
        {title}
      </Heading>
      <Panel variant="ornate" padding="lg" className={styles.panel}>
        <p className={styles.subtitle}>{subtitle}</p>
        {children}
      </Panel>
    </div>
  );
}
