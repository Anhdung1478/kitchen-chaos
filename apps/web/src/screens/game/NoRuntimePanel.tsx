import { useState } from "react";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { roomClient } from "../../net/roomClient";
import { Backdrop, Button, Panel } from "../../ui";
import styles from "./GameScreen.module.css";

const reloadPage = (): void => window.location.reload();

/**
 * Shown when the match cannot be shown on this client: no runtime could be built (an unknown
 * level, say), none arrived, or the scene's code failed to load. Offers Reload and Leave room.
 */
export function NoRuntimePanel() {
  const t = useT();
  const [leaving, setLeaving] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const leave = () => {
    setLeaving(true);
    setErrorCode(null);
    void roomClient.leave().then((r) => {
      setLeaving(false);
      // On success the room is cleared and RoomPhaseRouter takes the player to the menu.
      if (!r.ok) setErrorCode(r.code);
    });
  };
  return (
    // A stacking context of its own, so that the kitchen lies behind the plate and nothing else.
    <main
      className={styles.fallback}
      style={{ isolation: "isolate" }}
      data-testid="game-no-runtime"
    >
      <Backdrop />
      <Panel variant="ornate" padding="lg" className={styles.fallbackPlate}>
        <div className={styles.fallbackBody}>
          <p role="status">{t("error.unknown")}</p>
          {errorCode !== null ? (
            <p className={styles.error} role="alert">
              {errorMessage(t, errorCode)}
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button variant="secondary" onClick={reloadPage}>
              {t("game.reload")}
            </Button>
            <Button variant="danger" loading={leaving} onClick={leave}>
              {t("lobby.leave")}
            </Button>
          </div>
        </div>
      </Panel>
    </main>
  );
}
