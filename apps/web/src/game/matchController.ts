// The match sink the connection manager feeds (network-protocol.md §4, §6): it builds a new
// MatchRuntime on every match:start (a new match, a restart or a rejoin), forwards the match
// traffic to it, and owns what outlives a runtime: the HUD store's result and saved flag, the
// sampler's suspension and default blocking, and stopping the sound when the room is left.
// Registered once by App, never on a screen mount.
import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { MatchSink } from "../net/connection";
import type { InputMsg } from "../net/protocol";
import { useMatchHud } from "../state/matchHud";
import { audioEngine, stopMatchMusic } from "./audioBridge";
import { DEFAULT_BINDINGS } from "./bindings";
import { InputSampler } from "./inputSampler";
import { MatchRuntime } from "./runtime";

/** The app-wide sampler on window and document; App attaches it. Suspended until a match plays. */
export const inputSampler: InputSampler = new InputSampler({
  target: window,
  doc: document,
  bindings: DEFAULT_BINDINGS,
});
inputSampler.suspend("notPlaying");

/** The current match runtime; `generation` grows with every new runtime (a key for the scene). */
export const useRuntimeHolder: UseBoundStore<
  StoreApi<{ runtime: MatchRuntime | null; generation: number }>
> = create<{ runtime: MatchRuntime | null; generation: number }>()(() => ({
  runtime: null,
  generation: 0,
}));

export interface MatchControllerDeps {
  sampler: InputSampler;
  send: (m: InputMsg) => void;
  isConnected: () => boolean;
  resync: () => void;
  myUserId: () => string | null;
}

export function createMatchController(deps: MatchControllerDeps): MatchSink {
  const { sampler } = deps;
  sampler.suspend("notPlaying");

  // The settings overlay and a key capture send zero inputs (the match never pauses).
  useMatchHud.subscribe((s, prev) => {
    if (s.overlayOpen !== prev.overlayOpen) {
      if (s.overlayOpen) sampler.suspend("overlay");
      else sampler.resume("overlay");
    }
    if (s.captureActive !== prev.captureActive) {
      if (s.captureActive) sampler.suspend("capture");
      else sampler.resume("capture");
    }
  });

  let runtime: MatchRuntime | null = null;
  let runtimeMatchId: string | null = null;

  function stopPlaying(): void {
    sampler.setBlockDefaults(false);
    sampler.suspend("notPlaying");
  }

  return {
    onMatchStart(m) {
      runtime?.dispose();
      runtime = null;
      const hud = useMatchHud.getState();
      // The overlay and a key capture survive only a rejoin into the same match that is still
      // running; a restart or any other match starts with both closed.
      const keep =
        runtimeMatchId === m.matchId && (hud.phase === "countdown" || hud.phase === "playing");
      const { overlayOpen, captureActive } = hud;
      hud.reset();
      if (keep && (overlayOpen || captureActive)) {
        useMatchHud.getState().set({ overlayOpen, captureActive });
      }
      runtimeMatchId = m.matchId;
      try {
        runtime = new MatchRuntime({
          start: m,
          myUserId: deps.myUserId() ?? "",
          sampler,
          send: deps.send,
          isConnected: deps.isConnected,
          requestResync: deps.resync,
          nowMs: () => performance.now(),
        });
      } catch (err) {
        // An unknown level (a client older than the server) or a bug: nothing can be played.
        // Reported in every build, so a swallowed constructor error stays visible.
        console.error("[kc] cannot build the match", err);
      }
      useRuntimeHolder.setState((s) => ({ runtime, generation: s.generation + 1 }));
      if (runtime === null) {
        // The old runtime's music (a rejoin mid-match) must not play on over nothing.
        stopMatchMusic();
        stopPlaying();
        return;
      }
      sampler.setBlockDefaults(true);
      sampler.resume("notPlaying");
    },
    onSnapshot(s) {
      runtime?.onSnapshot(s);
    },
    onEvents(e) {
      runtime?.onEvents(e);
    },
    onMatchEnd(r) {
      // A player who reloads during the results gets match:end without match:start.
      if (runtime === null) useMatchHud.getState().set({ result: r });
      else runtime.onEnd(r);
      // The store owns these flags: a screen that is not mounted cannot be relied on to clear them.
      useMatchHud.getState().set({ overlayOpen: false, captureActive: false });
      stopPlaying();
    },
    onMatchSaved(s) {
      useMatchHud.getState().set({ saved: s });
    },
    onConnectionChange(connected) {
      runtime?.onConnectionChange(connected);
    },
    onRoomLeft() {
      runtime?.dispose();
      runtime = null;
      runtimeMatchId = null;
      useRuntimeHolder.setState({ runtime: null });
      stopPlaying();
      stopMatchMusic();
      audioEngine.stopAllLoops();
      useMatchHud.getState().reset();
    },
  };
}
