import type { GameSocket } from "../socket";

type Listener = (...args: never[]) => unknown;

/** One `emit` the client made, with its ack callback when it passed one. */
export interface EmittedRequest {
  event: string;
  payload: unknown;
  ack: ((response: unknown) => void) | null;
}

class FakeEmitter {
  private readonly listeners = new Map<string, Listener[]>();

  on(event: string, listener: Listener): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  off(event: string, listener: Listener): this {
    const list = this.listeners.get(event) ?? [];
    const at = list.indexOf(listener);
    if (at >= 0) this.listeners.set(event, [...list.slice(0, at), ...list.slice(at + 1)]);
    return this;
  }

  /** Calls the listeners registered right now (a copy, so a listener may remove itself). */
  fire(event: string, ...args: unknown[]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      (listener as (...a: unknown[]) => unknown)(...args);
    }
  }

  count(): number {
    let total = 0;
    for (const list of this.listeners.values()) total += list.length;
    return total;
  }
}

/**
 * A stand-in for the Socket.IO client socket: the parts the connection manager and the room
 * client use, plus helpers that let a test play the server.
 */
export class FakeSocket {
  connected = false;
  /** Like Socket.IO's `active`: true after `connect()` until the socket gives up for good. */
  active = false;
  connectCalls = 0;
  disconnectCalls = 0;
  readonly emitted: EmittedRequest[] = [];
  private readonly socketEvents = new FakeEmitter();
  /** The Socket.IO manager (`socket.io`), for `reconnect_failed`. */
  readonly io = new FakeEmitter();

  on(event: string, listener: Listener): this {
    this.socketEvents.on(event, listener);
    return this;
  }

  off(event: string, listener: Listener): this {
    this.socketEvents.off(event, listener);
    return this;
  }

  emit(event: string, payload: unknown, ack?: (response: unknown) => void): this {
    this.emitted.push({ event, payload, ack: ack ?? null });
    return this;
  }

  connect(): this {
    this.connectCalls += 1;
    this.active = true;
    return this;
  }

  /** Like Socket.IO: a connected socket emits `disconnect` with "io client disconnect". */
  disconnect(): this {
    this.disconnectCalls += 1;
    this.active = false;
    if (this.connected) {
      this.connected = false;
      this.socketEvents.fire("disconnect", "io client disconnect");
    }
    return this;
  }

  // ---------------------------------------------------------------- test helpers

  asGameSocket(): GameSocket {
    return this as unknown as GameSocket;
  }

  /** The server accepted the connection. */
  serverConnect(): void {
    this.connected = true;
    this.active = true;
    this.socketEvents.fire("connect");
  }

  /** The connection dropped. Socket.IO retries unless the server disconnected us. */
  serverDisconnect(reason = "transport close"): void {
    this.connected = false;
    this.active = reason !== "io server disconnect";
    this.socketEvents.fire("disconnect", reason);
  }

  /** A server event, or a reserved one such as `connect_error`. */
  fire(event: string, ...args: unknown[]): void {
    this.socketEvents.fire(event, ...args);
  }

  /** Listeners left on the socket and on its manager. */
  listenerCount(): number {
    return this.socketEvents.count() + this.io.count();
  }

  /** The most recent emit of `event`. */
  lastEmit(event: string): EmittedRequest | undefined {
    return this.emitted.filter((e) => e.event === event).at(-1);
  }
}
