import { useEffect, useRef } from "react";
import { BrowserRouter } from "react-router";
import { connection } from "../net/connection";
import { useSession } from "../state/session";
import { ToastHost } from "../ui";
import { RoomPhaseRouter } from "./RoomPhaseRouter";
import { AppRoutes } from "./routes";

export function App() {
  const started = useRef(false);
  useEffect(() => {
    // StrictMode runs effects twice in development; ask the server only once.
    if (started.current) return;
    started.current = true;
    void useSession.getState().bootstrap();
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
      <ToastHost />
    </BrowserRouter>
  );
}
