import { errorMessage } from "../i18n/labels";
import { useT } from "../i18n/useT";
import { useSession } from "../state/session";
import { Button, LanguageSwitch } from "../ui";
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
      <LanguageSwitch />
      <h1 className={styles.title}>{t("app.unreachable.title")}</h1>
      <p className={styles.body} role="alert">
        {errorMessage(t, reason === "network" ? "network" : "internal_error")}
      </p>
      <Button onClick={retry} data-testid="app-retry">
        {t("common.retry")}
      </Button>
    </main>
  );
}

/** Shown while the first "who am I" request is in flight. */
export function LoadingScreen() {
  const t = useT();
  return (
    <div className={styles.center} role="status" data-testid="app-loading">
      <LanguageSwitch />
      <p className={styles.body}>{t("common.loading")}</p>
    </div>
  );
}
