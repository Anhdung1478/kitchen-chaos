import { errorMessage } from "../i18n/labels";
import { useT } from "../i18n/useT";
import { useSession } from "../state/session";
import { cx } from "../ui/cx";
import { Backdrop, Button, LanguageSwitch, Panel } from "../ui";
import { Logo } from "../ui/Logo";
import { TitleArt } from "../ui/TitleArt";
import styles from "./UnreachableScreen.module.css";

/** Shown when the server could not be asked who is logged in: never a bare login form. */
export function UnreachableScreen() {
  const t = useT();
  const reason = useSession((s) => s.unreachableReason) ?? "server";

  // retryBootstrap switches the session to "checking", which replaces this screen with the loader.
  const retry = () => {
    void useSession.getState().retryBootstrap();
  };

  return (
    <main className={styles.center} data-testid="app-unreachable" data-reason={reason}>
      <Backdrop ground="top" />
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <Logo as="p" className={styles.logo} />
      <Panel variant="ornate" padding="lg" className={styles.card}>
        <div className={styles.plate}>
          <h1 className={styles.title}>{t("app.unreachable.title")}</h1>
          <p className={styles.body} role="alert">
            {errorMessage(t, reason === "network" ? "network" : "internal_error")}
          </p>
          <Button onClick={retry} size="lg" block data-testid="app-retry">
            {t("common.retry")}
          </Button>
        </div>
      </Panel>
    </main>
  );
}

/** Shown while the first "who am I" request is in flight. */
export function LoadingScreen() {
  const t = useT();
  return (
    <div className={styles.center} role="status" data-testid="app-loading" data-waiting="">
      <TitleArt />
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <p className={cx("kc-late", styles.loading)}>{t("common.loading")}</p>
    </div>
  );
}
