import { useRef, type ReactNode } from "react";
import { Outlet } from "react-router";
import { useHandover } from "../../app/handover";
import { useT } from "../../i18n/useT";
import { Heading, LanguageSwitch, Panel } from "../../ui";
import { cx } from "../../ui/cx";
import { Logo } from "../../ui/Logo";
import { TitleArt } from "../../ui/TitleArt";
import styles from "./AuthLayout.module.css";

/**
 * What the login, register and password reset screens share, and what stays when one follows another:
 * the title picture, the language switch and the logo. The screen itself (`AuthLayout`) is under them.
 * It is placed from the top, so a plate that grows moves nothing above it.
 */
export function AuthFrame() {
  const t = useT();
  const screen = useRef<HTMLDivElement>(null);
  useHandover(screen, "part");
  return (
    <main className={styles.page}>
      <TitleArt />
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <div className={styles.side}>
        <Logo />
        <p className={styles.tagline}>{t("menu.tagline")}</p>
        <div ref={screen} className={cx(styles.screen, styles.rises)}>
          <Outlet />
        </div>
      </div>
    </main>
  );
}

/** One of those screens: its plate, headed by what it is for. */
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
    <Panel className={styles.plate}>
      <Heading center className={styles.title}>
        {title}
      </Heading>
      <p className={styles.subtitle}>{subtitle}</p>
      {children}
    </Panel>
  );
}
