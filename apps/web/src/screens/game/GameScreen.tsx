import { lazy, Suspense, useEffect, useState } from "react";
import { LoadingScreen } from "../../app/UnreachableScreen";
import { useRuntimeHolder } from "../../game/matchController";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { roomClient } from "../../net/roomClient";
import { useRoom } from "../../state/room";
import { Button, Panel } from "../../ui";
import { CountdownOverlay } from "../hud/CountdownOverlay";
import styles from "./GameScreen.module.css";
import { ReconnectingOverlay } from "./ReconnectingOverlay";

// R3F and the scene live in their own chunk. The app fetches it in the background once it has
// started, so the countdown does not show on an empty background while the chunk downloads; tests
// skip the prefetch and only load the chunk when a runtime is rendered.
const loadGameCanvas = () => import("../../scene/GameCanvas");
if (import.meta.env.MODE !== "test") void loadGameCanvas().catch(() => undefined);
const GameCanvas = lazy(() => loadGameCanvas().then((m) => ({ default: m.GameCanvas })));

/** How long the screen waits for a runtime before it offers to leave instead of loading for ever. */
export const NO_RUNTIME_GRACE_MS = 5000;

const reloadPage = (): void => window.location.reload();

/** Shown when the match could not be built on this client (an unknown level, say). */
function NoRuntimePanel() {
  const t = useT();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => {
    setLeaving(true);
    setError(null);
    void roomClient.leave().then((r) => {
      setLeaving(false);
      // On success the room is cleared and RoomPhaseRouter takes the player to the menu.
      if (!r.ok) setError(errorMessage(t, r.code));
    });
  };
  return (
    <main className={styles.fallback} data-testid="game-no-runtime">
      <Panel>
        <div className={styles.fallbackBody}>
          <p role="status">{t("error.unknown")}</p>
          {error !== null ? (
            <p className={styles.error} role="alert">
              {error}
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

/**
 * The match screen: the WebGL canvas (a fresh one for every runtime generation: a restart or a
 * rejoin), then the HUD layers over it. Nothing here changes per frame; the canvas's frame loop
 * reads the runtime imperatively. Navigation stays with RoomPhaseRouter.
 */
export function GameScreen() {
  const runtime = useRuntimeHolder((s) => s.runtime);
  const generation = useRuntimeHolder((s) => s.generation);
  const inMatch = useRoom((s) => s.room?.phase === "countdown" || s.room?.phase === "playing");
  const [mountGeneration] = useState(() => useRuntimeHolder.getState().generation);
  /** The generation during which the grace period ran out without a runtime. */
  const [expiredAt, setExpiredAt] = useState<number | null>(null);

  useEffect(() => {
    if (runtime !== null) return;
    const timer = setTimeout(() => setExpiredAt(generation), NO_RUNTIME_GRACE_MS);
    return () => clearTimeout(timer);
  }, [runtime, generation]);

  if (runtime === null) {
    // A match:start that built no runtime while we watched, or none arriving in time. A generation
    // above 0 alone is not enough: it stays above 0 after a previous room, before this match's start.
    const failed = generation !== mountGeneration || expiredAt === generation;
    return failed && inMatch ? <NoRuntimePanel /> : <LoadingScreen />;
  }

  return (
    <div className={styles.screen}>
      <div className={styles.canvas} data-testid="game-canvas">
        <Suspense fallback={null}>
          <GameCanvas key={generation} runtime={runtime} />
        </Suspense>
      </div>
      {/* The HUD layer (Task 19) goes here. */}
      <CountdownOverlay />
      <ReconnectingOverlay />
    </div>
  );
}
