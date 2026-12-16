import type { MatchCoordinator } from "../match/MatchCoordinator";
import type { Logger } from "../util/logger";
import type { ConnectionRegistry } from "./connections";
import { clientPayloadSchemas } from "./schemas";
import type { SocketGuard } from "./socketGuard";
import type { KcSocket } from "./types";

export interface MatchHandlerDeps {
  coordinator: MatchCoordinator;
  guard: SocketGuard;
  connections: ConnectionRegistry;
  logger: Logger;
}

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

/**
 * `match:input` (no ack) of one authenticated socket. Only the user's current socket may drive the
 * user's slot, and the slot always comes from the socket's own user, never from the payload. Over
 * the per-socket input rate the input is dropped silently; a payload that fails the shared schema
 * counts as invalid (past the limit the socket is disconnected). Refusals by the match (late,
 * stale, out of phase) are normal and dropped silently; they do not count as invalid payloads.
 */
export function registerMatchHandlers(socket: KcSocket, deps: MatchHandlerDeps): void {
  const { coordinator, guard, connections, logger } = deps;
  const { userId } = socket.data.user;
  socket.on("match:input", (payload) => {
    if (!connections.isCurrent(socket)) return;
    if (!guard.allowInput(socket.id)) return;
    const parsed = clientPayloadSchemas["match:input"].safeParse(payload);
    if (!parsed.success) {
      if (guard.recordInvalid(socket.id)) {
        logger.info("socket disconnected for invalid payloads", { userId });
        socket.disconnect(true);
      }
      return;
    }
    try {
      coordinator.submitInput(userId, parsed.data);
    } catch (error) {
      logger.error("an input failed", { userId, errorClass: errorClass(error) });
    }
  });
}
