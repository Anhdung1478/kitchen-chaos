import { E2E_BASE_URL, E2E_CONTROL_URL } from "./environment";

// The spec side of support/gameServerSupervisor.ts: restart the e2e game server, or make sure one
// is running (after a failed test, so the next spec finds a healthy server).

export interface Restart {
  oldPid: number | null;
  newPid: number;
  oldExit: { code: number | null; signal: string | null } | null;
}

/** A restart stops the old process tree, waits for its port, and starts and checks a new one. */
const RESTART_TIMEOUT_MS = 120_000;

/** Stops the game server's process and starts a fresh one; resolves once it answers again. */
export async function restartGameServer(): Promise<Restart> {
  const response = await fetch(`${E2E_CONTROL_URL}/restart`, {
    method: "POST",
    signal: AbortSignal.timeout(RESTART_TIMEOUT_MS),
  });
  const body = (await response.json()) as Restart | { error: string };
  if (!response.ok || "error" in body) {
    throw new Error(`the game server restart failed (${response.status}): ${JSON.stringify(body)}`);
  }
  await expectHealthyThroughWebServer();
  return body;
}

/** Restarts the game server unless one is running and healthy. */
export async function ensureGameServerUp(): Promise<void> {
  const response = await fetch(`${E2E_CONTROL_URL}/status`, {
    signal: AbortSignal.timeout(10_000),
  });
  const status = (await response.json()) as { pid: number | null; healthy: boolean };
  if (status.pid === null || !status.healthy) await restartGameServer();
}

/** GET /api/health through the web server's proxy, as the pages reach the game server. */
async function expectHealthyThroughWebServer(): Promise<void> {
  const response = await fetch(`${E2E_BASE_URL}/api/health`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`/api/health through the web server: ${response.status}`);
}
