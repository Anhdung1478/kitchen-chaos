import { CHAPTERS } from "@kc/game-content";
import { lazy, Suspense, useEffect, useState } from "react";
import { LoadingScreen } from "../../app/UnreachableScreen";
import { useRuntimeHolder } from "../../game/matchController";
import { useRoom } from "../../state/room";
import { Backdrop } from "../../ui";
import { Hud } from "../hud/Hud";
import { SettingsOverlay } from "../settings/SettingsOverlay";
import { CountdownOverlay } from "../hud/CountdownOverlay";
import { WorldLabels } from "../hud/WorldLabels";
import styles from "./GameScreen.module.css";
import { NoRuntimePanel } from "./NoRuntimePanel";
import { ReconnectingOverlay } from "./ReconnectingOverlay";
import { SceneErrorBoundary } from "./SceneErrorBoundary";

// R3F and the scene live in their own chunk. The app fetches it in the background once it has
// started, so the countdown does not show on an empty background while the chunk downloads; tests
// skip the prefetch and only load the chunk when a runtime is rendered. A failed download is shown
// by SceneErrorBoundary when the canvas is rendered.
const loadGameCanvas = () => import("../../scene/GameCanvas");
if (import.meta.env.MODE !== "test") void loadGameCanvas().catch(() => undefined);
const GameCanvas = lazy(() => loadGameCanvas().then((m) => ({ default: m.GameCanvas })));

/**
 * How long the screen waits, once connected, for this match's runtime before it offers to leave
 * instead of loading for ever.
 */
export const NO_RUNTIME_GRACE_MS = 5000;

/**
 * The match screen: the WebGL canvas (a fresh one for every runtime generation: a restart or a
 * rejoin), then the HUD layers over it. Nothing here changes per frame; the canvas's frame loop
 * reads the runtime imperatively. Navigation stays with RoomPhaseRouter.
 */
export function GameScreen() {
  const held = useRuntimeHolder((s) => s.runtime);
  const generation = useRuntimeHolder((s) => s.generation);
  const roomMatchId = useRoom((s) => s.room?.matchId ?? null);
  const inMatch = useRoom((s) => s.room?.phase === "countdown" || s.room?.phase === "playing");
  const connected = useRoom((s) => s.status === "connected");
  // The holder keeps the last runtime through results and the lobby; on a restart the room's new
  // phase arrives before the new match:start. A runtime of another match is no runtime here.
  const runtime = held !== null && held.start.matchId === roomMatchId ? held : null;
  const [mountGeneration] = useState(() => useRuntimeHolder.getState().generation);
  /** The generation during which the grace period ran out without a runtime. */
  const [expiredAt, setExpiredAt] = useState<number | null>(null);
  const waiting = runtime === null;
  useEffect(() => {
    // Not while (re)connecting: a reload mid-match with a slow connect is still loading.
    if (!waiting || !connected) return;
    const timer = setTimeout(() => setExpiredAt(generation), NO_RUNTIME_GRACE_MS);
    return () => clearTimeout(timer);
  }, [waiting, connected, generation]);

  if (runtime === null) {
    // A match:start that built no runtime while we watched, or none arriving in time. A generation
    // above 0 alone is not enough: it stays above 0 after a previous room, before this match's start.
    const failed = generation !== mountGeneration || expiredAt === generation;
    return failed && inMatch ? <NoRuntimePanel /> : <LoadingScreen />;
  }

  return (
    <div className={styles.screen}>
      {/* The lobby's picture stays until the kitchen has been drawn. */}
      <Backdrop chapter={CHAPTERS.find((c) => c.id === runtime.level.def.theme)?.id} />
      {/* The layers over the scene go with it: without a kitchen there is only the message. */}
      <SceneErrorBoundary>
        <div className={styles.canvas} data-testid="game-canvas">
          <Suspense fallback={null}>
            <GameCanvas key={generation} runtime={runtime} />
          </Suspense>
        </div>
        <WorldLabels />
        <Hud />
        <CountdownOverlay />
        <SettingsOverlay />
      </SceneErrorBoundary>
      <ReconnectingOverlay />
    </div>
  );
}
