import { E2E_BASE_URL, E2E_CONTROL_URL } from "./environment";

// The spec side of support/gameServerSupervisor.ts: restart the e2e game server, or make sure one
// is running (after a failed test, so the next spec finds a healthy server).

export interface Restart {
  oldPid: number | null;
  newPid: number;
  oldExit: { code: number | null; signal: string | null } | null;
}

interface Status {
  pid: number | null;
  healthy: boolean;
  restarting: boolean;
}

/**
 * The supervisor's own bounds for one restart: the old tree's exit (15 s), its port (15 s) and the
 * new server's health (60 s), with room to spare.
 */
const RESTART_TIMEOUT_MS = 120_000;

/**
 * Stops the game server's process and starts a fresh one; resolves once it answers again. A
 * restart already under way (one a failed test left behind) is waited for instead.
 */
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

async function readStatus(): Promise<Status> {
  const response = await fetch(`${E2E_CONTROL_URL}/status`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`the supervisor's status: ${response.status}`);
  return (await response.json()) as Status;
}

/**
 * Leaves a running, healthy game server: restarts it unless it already is one (joining a restart
 * that is under way), and tries once more if that restart fails. At most two restarts and two
 * status reads: about 4 min, within the after-hooks time Playwright gives a test whose timeout is
 * longer (the after hooks get the test's own timeout again, separately).
 */
export async function ensureGameServerUp(): Promise<void> {
  const status = await readStatus();
  if (status.pid !== null && status.healthy && !status.restarting) return;
  try {
    await restartGameServer();
  } catch {
    await restartGameServer();
  }
  const after = await readStatus();
  if (after.pid === null || !after.healthy) {
    throw new Error(`no healthy game server after recovery: ${JSON.stringify(after)}`);
  }
}

/** GET /api/health through the web server's proxy, as the pages reach the game server. */
async function expectHealthyThroughWebServer(): Promise<void> {
  const response = await fetch(`${E2E_BASE_URL}/api/health`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`/api/health through the web server: ${response.status}`);
}
