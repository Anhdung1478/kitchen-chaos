import { useEffect } from "react";
import { checkServerHealth } from "../net/health";
import { HelloScene } from "../scene/HelloScene";
import { useAppStore, type ServerStatus } from "../state/appStore";

const STATUS_TEXT: Record<ServerStatus, string> = {
  checking: "Checking server…",
  online: "Server online",
  offline: "Server offline",
};

export function App() {
  const serverStatus = useAppStore((state) => state.serverStatus);
  const setServerStatus = useAppStore((state) => state.setServerStatus);

  useEffect(() => {
    let cancelled = false;
    void checkServerHealth().then((status) => {
      if (!cancelled) {
        setServerStatus(status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [setServerStatus]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Kitchen Chaos</h1>
        <span className={`status status-${serverStatus}`} data-testid="server-status">
          {STATUS_TEXT[serverStatus]}
        </span>
      </header>
      <main className="app-scene">
        <HelloScene />
      </main>
    </div>
  );
}
