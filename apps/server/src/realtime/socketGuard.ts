import { SlidingWindowLimiter } from "../auth/rateLimiter";
import { LIMITS } from "../config/limits";
import type { Clock } from "../time/clock";

/**
 * Per-socket limits (network-protocol.md §2 "Rate limits"), keyed by socket id on the injected clock:
 * `LIMITS.socketInputs`, `socketLobbyRequests` and `socketInvalidPayloads`. A refused input or lobby
 * request is not recorded and an invalid payload past the limit is not recorded either, so a flood
 * keeps at most limit (+1) event times per socket. `forget` drops a socket's entries on disconnect;
 * that is why these limiters are not in `services.limiters`.
 */
export class SocketGuard {
  private readonly inputs: SlidingWindowLimiter;
  private readonly lobby: SlidingWindowLimiter;
  private readonly invalid: SlidingWindowLimiter;

  constructor(clock: Clock) {
    this.inputs = new SlidingWindowLimiter({ ...LIMITS.socketInputs, clock });
    this.lobby = new SlidingWindowLimiter({ ...LIMITS.socketLobbyRequests, clock });
    this.invalid = new SlidingWindowLimiter({ ...LIMITS.socketInvalidPayloads, clock });
  }

  /** One `match:input`: false (and nothing recorded) past 90 in 1 s. */
  allowInput(socketId: string): boolean {
    return this.inputs.tryConsume(socketId);
  }

  /** One lobby request: false (and nothing recorded) past 10 in 1 s. */
  allowLobby(socketId: string): boolean {
    return this.lobby.tryConsume(socketId);
  }

  /**
   * Records one invalid payload. True when the socket has sent more than 20 in 10 s: the caller
   * disconnects it (ruling: 20 are tolerated, the 21st disconnects).
   */
  recordInvalid(socketId: string): boolean {
    const { limit } = LIMITS.socketInvalidPayloads;
    if (this.invalid.count(socketId) > limit) return true;
    this.invalid.record(socketId);
    return this.invalid.count(socketId) > limit;
  }

  /** Drops everything kept for the socket (call it on disconnect). */
  forget(socketId: string): void {
    this.inputs.reset(socketId);
    this.lobby.reset(socketId);
    this.invalid.reset(socketId);
  }

  /** Event times kept for one socket, across the three limits (for tests). */
  trackedEvents(socketId: string): number {
    return this.inputs.count(socketId) + this.lobby.count(socketId) + this.invalid.count(socketId);
  }

  /** Socket entries kept, across the three limits (for tests). */
  trackedSockets(): number {
    return this.inputs.size() + this.lobby.size() + this.invalid.size();
  }
}
