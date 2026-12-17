import { lazy, Suspense, useEffect, useState } from "react";
import { LoadingScreen } from "../../app/UnreachableScreen";
import { useRuntimeHolder } from "../../game/matchController";
import { thumbnails } from "../../scene/thumbnails";
import { matchIconKeys } from "../../scene/thumbnailsPreload";
import { useMatchHud } from "../../state/matchHud";
import { useRoom } from "../../state/room";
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
  // While the match runs, icons are only drawn in idle time and never forced (see ThumbnailService).
  const matchOn = useMatchHud((s) => s.phase === "countdown" || s.phase === "playing");
  useEffect(() => {
    thumbnails.setBusy(matchOn);
    return () => thumbnails.setBusy(false);
  }, [matchOn]);
  // In play the icon service never waits for the GPU nor makes a context (see setPlaying).
  const playing = useMatchHud((s) => s.phase === "playing");
  useEffect(() => {
    thumbnails.setPlaying(playing);
    return () => thumbnails.setPlaying(false);
  }, [playing]);
  // Every icon this match's order cards can show is drawn from the countdown on (after the effect
  // above, so in idle slices that never wait for the GPU), not when its first order arrives in play.
  const menu = runtime?.level.def.menu ?? null;
  useEffect(() => {
    if (menu === null || !matchOn) return;
    // The icon context is made now, before the match canvas holds the service. A page entering in
    // play (a reload mid-match) makes it here too, once (see ThumbnailService.prepare).
    thumbnails.prepare();
    thumbnails.preload(matchIconKeys(menu));
  }, [menu, matchOn]);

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
      <div className={styles.canvas} data-testid="game-canvas">
        <SceneErrorBoundary>
          <Suspense fallback={null}>
            <GameCanvas key={generation} runtime={runtime} />
          </Suspense>
        </SceneErrorBoundary>
      </div>
      <WorldLabels />
      <Hud />
      <CountdownOverlay />
      <ReconnectingOverlay />
      <SettingsOverlay />
    </div>
  );
}
