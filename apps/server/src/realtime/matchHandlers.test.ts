import { describe, expect, it, vi } from "vitest";
import { LIMITS } from "../config/limits";
import type { MatchCoordinator } from "../match/MatchCoordinator";
import { ManualClock } from "../time/manualClock";
import { ConnectionRegistry } from "./connections";
import { registerMatchHandlers } from "./matchHandlers";
import { SocketGuard } from "./socketGuard";
import type { KcSocket } from "./types";

type Listener = (payload: unknown) => void;

const INPUT = { seq: 1, mx: 1, my: 0, prep: false };

function setup(opts: { submit?: () => never } = {}) {
  const connections = new ConnectionRegistry();
  const guard = new SocketGuard(new ManualClock());
  const submitInput = vi.fn(opts.submit ?? (() => "accepted" as const));
  const coordinator = { submitInput } as unknown as MatchCoordinator;
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  function connect(id: string, userId: string) {
    const listeners = new Map<string, Listener>();
    const socket = {
      id,
      data: { user: { userId }, sessionId: `s-${id}` },
      on: (event: string, listener: Listener) => listeners.set(event, listener),
      disconnect: vi.fn(),
    } as unknown as KcSocket;
    connections.register(socket);
    registerMatchHandlers(socket, { coordinator, guard, connections, logger });
    return { socket, send: (payload: unknown) => listeners.get("match:input")?.(payload) };
  }
  return { connections, guard, submitInput, logger, connect };
}

describe("registerMatchHandlers", () => {
  it("submits a valid input for the socket's own user, whatever the payload says", () => {
    const { submitInput, connect } = setup();
    const { send } = connect("sock-a", "user-a");
    send({ ...INPUT, slot: 3, userId: "user-b" });
    expect(submitInput).toHaveBeenCalledTimes(1);
    expect(submitInput).toHaveBeenCalledWith("user-a", INPUT);
  });

  it("ignores a socket that is no longer the user's current one", () => {
    const { submitInput, connect } = setup();
    const old = connect("sock-1", "user-a");
    connect("sock-2", "user-a");
    old.send(INPUT);
    expect(submitInput).not.toHaveBeenCalled();
  });

  it("drops inputs over the per-socket rate silently", () => {
    const { submitInput, guard, connect } = setup();
    const { socket, send } = connect("sock-a", "user-a");
    for (let i = 0; i < LIMITS.socketInputs.limit + 5; i += 1) send({ ...INPUT, seq: i + 1 });
    expect(submitInput).toHaveBeenCalledTimes(LIMITS.socketInputs.limit);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(guard.recordInvalid("sock-a")).toBe(false); // nothing was counted as invalid
  });

  it("counts schema failures as invalid payloads and disconnects past the limit", () => {
    const { submitInput, connect } = setup();
    const { socket, send } = connect("sock-a", "user-a");
    for (let i = 0; i < LIMITS.socketInvalidPayloads.limit; i += 1) send({ seq: -1 });
    expect(socket.disconnect).not.toHaveBeenCalled();
    send({ ...INPUT, mx: 5 });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(submitInput).not.toHaveBeenCalled();
  });

  it("logs a throwing match without letting it escape", () => {
    const { logger, connect } = setup({
      submit: () => {
        throw new TypeError("engine bug");
      },
    });
    const { send } = connect("sock-a", "user-a");
    expect(() => send(INPUT)).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith("an input failed", {
      userId: "user-a",
      errorClass: "TypeError",
    });
  });
});
