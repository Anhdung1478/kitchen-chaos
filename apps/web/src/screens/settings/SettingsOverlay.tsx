import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { inputSampler } from "../../game/matchController";
import { roomClient } from "../../net/roomClient";
import { useMatchHud } from "../../state/matchHud";
import { useRoom } from "../../state/room";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { Modal } from "../../ui/Modal";
import { SettingsPanel } from "./SettingsPanel";
import styles from "./SettingsPanel.module.css";

const setOverlay = (overlayOpen: boolean) => useMatchHud.getState().set({ overlayOpen });

/**
 * The settings panel over the running match. Opening it only stops this player's input (the
 * sampler sends zero frames): the runtime keeps stepping, sending and applying snapshots.
 * The settings key is the one place Escape is handled here (the dialogs ignore it), so one key
 * press can never close and reopen the overlay; a key capture takes Escape before it gets here.
 */
export function SettingsOverlay() {
  const t = useT();
  const open = useMatchHud((s) => s.overlayOpen);
  // Nobody else holds a slot in the room: leaving ends the match.
  const alone = useRoom((s) => s.room?.players.length === 1);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const confirmingRef = useRef(false);
  const setConfirm = (on: boolean) => {
    confirmingRef.current = on;
    setConfirming(on);
    if (!on) setErrorCode(null);
  };

  useEffect(() => {
    return inputSampler.onOpenSettings(() => {
      if (confirmingRef.current) {
        setConfirm(false);
        return;
      }
      const next = !useMatchHud.getState().overlayOpen;
      // A focused button would turn the game's Space into a click.
      if (next && document.activeElement instanceof HTMLElement) document.activeElement.blur();
      setOverlay(next);
    });
  }, []);

  useEffect(() => {
    if (!open) setConfirm(false);
  }, [open]);

  const leave = () => {
    setLeaving(true);
    setErrorCode(null);
    void roomClient.leave().then((r) => {
      setLeaving(false);
      // On success the room is cleared and the room router leaves this screen.
      if (!r.ok) setErrorCode(r.code);
    });
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => setOverlay(false)}
        title={t("settings.title")}
        variant="hudOverlay"
        closeOnEscape={false}
        showClose={false}
        fill
        testId="settings-overlay"
      >
        <IconButton
          icon="cross"
          label={t("common.a11y.closeDialog")}
          className={styles.close}
          onClick={() => setOverlay(false)}
          data-testid="settings-close"
        />
        <p className={styles.note}>{t("settings.overlayNote")}</p>
        <SettingsPanel
          action={
            <Button
              variant="danger"
              onClick={() => setConfirm(true)}
              data-testid="settings-leave-match"
            >
              {t("game.leaveMatch")}
            </Button>
          }
        />
      </Modal>
      <Modal
        open={open && confirming}
        onClose={() => setConfirm(false)}
        title={t("game.leaveConfirmTitle")}
        closeOnEscape={false}
        showClose={false}
        narrow
      >
        <p>{t(alone ? "game.leaveConfirmBodySolo" : "game.leaveConfirmBody")}</p>
        {errorCode !== null ? (
          <p className={styles.captureError} role="alert">
            {errorMessage(t, errorCode)}
          </p>
        ) : null}
        <div className={styles.footer}>
          <Button variant="secondary" onClick={() => setConfirm(false)}>
            {t("game.stay")}
          </Button>
          <Button
            variant="danger"
            loading={leaving}
            onClick={leave}
            data-testid="settings-leave-confirm"
          >
            {t("game.leaveMatch")}
          </Button>
        </div>
      </Modal>
    </>
  );
}
