import { useEffect, useRef } from "react";
import { BrowserRouter } from "react-router";
import { applyVolumes, uiClickSound, unlockAudioOnFirstGesture } from "../game/audioBridge";
import { resolveBindings } from "../game/bindings";
import { installDebugHook } from "../game/debugHook";
import { createMatchController, inputSampler } from "../game/matchController";
import { connection } from "../net/connection";
import { roomClient } from "../net/roomClient";
import { ReconnectingOverlay } from "../screens/game/ReconnectingOverlay";
import { useSession } from "../state/session";
import { setSettingsApplier } from "../state/settings";
import { setUiSoundHandler, ToastHost } from "../ui";
import { RoomPhaseRouter } from "./RoomPhaseRouter";
import { AppRoutes } from "./routes";

/** The app's one match sink: created once, registered with the connection by App. */
const matchSink = createMatchController({
  sampler: inputSampler,
  send: (m) => {
    connection.socket()?.emit("match:input", m);
  },
  isConnected: () => connection.socket()?.connected === true,
  resync: () => void resyncMatch(),
  myUserId: () => useSession.getState().user?.id ?? null,
});

/** Asks the server for a keyframe after an inconsistent snapshot and applies the answer. */
async function resyncMatch(): Promise<void> {
  const r = await roomClient.resync();
  if (r.ok) {
    if (r.value.keyframe !== null) matchSink.onSnapshot(r.value.keyframe);
  } else if (r.code === "not_in_room") {
    connection.roomLeft();
  }
  // offline, timeout, invalid_payload: the next inconsistent snapshot asks again (at most 1/s).
}

export function App() {
  const started = useRef(false);
  useEffect(() => {
    // StrictMode runs effects twice in development; ask the server only once.
    if (started.current) return;
    started.current = true;
    void useSession.getState().bootstrap();
  }, []);

  // Before the connection starts, so no match traffic arrives without a sink. Every call here is
  // idempotent or undone by the cleanup, so StrictMode's mount, unmount, mount is harmless.
  useEffect(() => {
    connection.setMatchSink(matchSink);
    inputSampler.attach();
    installDebugHook(window, import.meta.env);
    unlockAudioOnFirstGesture(window);
    setSettingsApplier((v) => {
      applyVolumes(v.audio);
      inputSampler.setBindings(resolveBindings(v.keyBindings));
    });
    setUiSoundHandler(uiClickSound);
    return () => {
      connection.setMatchSink(null);
      inputSampler.detach();
      setUiSoundHandler(null);
    };
  }, []);

  // start() and stop() are idempotent and symmetrical, so StrictMode's mount, unmount, mount
  // leaves exactly one session subscription and at most one socket.
  useEffect(() => {
    connection.start();
    return () => connection.stop();
  }, []);

  return (
    <BrowserRouter>
      <AppRoutes />
      <RoomPhaseRouter />
      {/* Outside the screens: once, and in its place while one screen follows another. */}
      <ReconnectingOverlay />
      <ToastHost />
    </BrowserRouter>
  );
}
