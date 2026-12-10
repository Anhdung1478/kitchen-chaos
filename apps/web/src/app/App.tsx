import { useEffect, useRef } from "react";
import { BrowserRouter } from "react-router";
import { useSession } from "../state/session";
import { ToastHost } from "../ui";
import { AppRoutes } from "./routes";

export function App() {
  const started = useRef(false);
  useEffect(() => {
    // StrictMode runs effects twice in development; ask the server only once.
    if (started.current) return;
    started.current = true;
    void useSession.getState().bootstrap();
  }, []);

  return (
    <BrowserRouter>
      <AppRoutes />
      <ToastHost />
    </BrowserRouter>
  );
}
