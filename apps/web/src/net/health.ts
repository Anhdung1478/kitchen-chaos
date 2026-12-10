import type { ServerStatus } from "../state/appStore";

/**
 * Asks the server whether it is up (GET /api/health, proxied to :3100 by Vite in development).
 * Never throws: any network or format problem counts as "offline".
 */
export async function checkServerHealth(fetchFn: typeof fetch = fetch): Promise<ServerStatus> {
  try {
    const response = await fetchFn("/api/health", { headers: { accept: "application/json" } });
    if (!response.ok) {
      return "offline";
    }
    const body: unknown = await response.json();
    const ok = typeof body === "object" && body !== null && "ok" in body && body.ok === true;
    return ok ? "online" : "offline";
  } catch {
    return "offline";
  }
}
