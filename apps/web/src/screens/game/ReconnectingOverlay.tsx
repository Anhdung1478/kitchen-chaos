import { useEffect, useState } from "react";
import { useRuntimeHolder } from "../../game/matchController";
import { useT } from "../../i18n/useT";
import { useRoom } from "../../state/room";
import { Button, Modal } from "../../ui";

/** After this long reconnecting, the overlay adds the "check your internet" hint. */
export const RECONNECT_SLOW_MS = 15_000;

const noop = (): void => undefined;
const reloadPage = (): void => window.location.reload();

/** Mounted for one drop, so every drop counts its own 15 s. */
function ReconnectingBody() {
  const t = useT();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), RECONNECT_SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <p>{t("game.reconnecting.body")}</p>
      {slow ? <p role="status">{t("game.reconnecting.slow")}</p> : null}
    </>
  );
}

/**
 * Over the match while the socket is reconnecting ("Reconnecting…", the slow hint after 15 s) or
 * lost for good (the connection-lost message with a Reload action, never "Reconnecting…" for
 * ever). A dialog without a close button; it closes when the connection returns (the rejoin's
 * match:start rebuilds the scene).
 */
export function ReconnectingOverlay({ reload = reloadPage }: { reload?: () => void } = {}) {
  const t = useT();
  const status = useRoom((s) => s.status);
  const hasRuntime = useRuntimeHolder((s) => s.runtime !== null);
  if (!hasRuntime || (status !== "reconnecting" && status !== "offline")) return null;
  const offline = status === "offline";
  return (
    <Modal
      open
      onClose={noop}
      closeOnEscape={false}
      showClose={false}
      title={offline ? t("hud.connection.lost") : t("game.reconnecting.title")}
      testId="reconnecting-overlay"
    >
      {offline ? (
        <>
          <p role="alert">{t("error.connectionLost")}</p>
          <Button onClick={reload}>{t("game.reload")}</Button>
        </>
      ) : (
        <ReconnectingBody />
      )}
    </Modal>
  );
}
