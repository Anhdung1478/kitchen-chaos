import type { KcSocket } from "./types";

/**
 * The live sockets: at most one per user (network-protocol.md §2), indexed by user id and by
 * session id. Every socket in the session index is the current socket of its user, so both maps
 * always hold exactly the live, registered sockets.
 */
export class ConnectionRegistry {
  private readonly byUser = new Map<string, KcSocket>();
  private readonly bySessionId = new Map<string, KcSocket>();

  /**
   * Makes `socket` its user's current socket. Returns the socket it replaced, which is already
   * forgotten here: the caller tells it `session:replaced` and disconnects it.
   */
  register(socket: KcSocket): KcSocket | undefined {
    const { userId } = socket.data.user;
    const previous = this.byUser.get(userId);
    if (previous === socket) return undefined;
    if (previous !== undefined) this.forgetSession(previous);
    this.byUser.set(userId, socket);
    this.bySessionId.set(socket.data.sessionId, socket);
    return previous;
  }

  current(userId: string): KcSocket | undefined {
    return this.byUser.get(userId);
  }

  isCurrent(socket: KcSocket): boolean {
    return this.byUser.get(socket.data.user.userId) === socket;
  }

  /** The live socket authenticated with this session, if any. */
  bySession(sessionId: string): KcSocket | undefined {
    return this.bySessionId.get(sessionId);
  }

  /**
   * Forgets a socket that went away. False when it was not the current socket (it was replaced or
   * never registered): its disconnect is stale and must not count as the player leaving.
   */
  unregister(socket: KcSocket): boolean {
    if (!this.isCurrent(socket)) return false;
    this.byUser.delete(socket.data.user.userId);
    this.forgetSession(socket);
    return true;
  }

  /** Every current socket. */
  all(): KcSocket[] {
    return [...this.byUser.values()];
  }

  /** The number of users with a live socket. */
  size(): number {
    return this.byUser.size;
  }

  /** The number of entries in the session index (equal to `size()`). */
  sessionCount(): number {
    return this.bySessionId.size;
  }

  private forgetSession(socket: KcSocket): void {
    if (this.bySessionId.get(socket.data.sessionId) === socket) {
      this.bySessionId.delete(socket.data.sessionId);
    }
  }
}
