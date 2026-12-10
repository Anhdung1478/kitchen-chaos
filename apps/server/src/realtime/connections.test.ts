import { describe, expect, it } from "vitest";
import { ConnectionRegistry } from "./connections";
import type { KcSocket } from "./types";

let nextId = 0;

/** Just the fields the registry reads. */
function fakeSocket(userId: string, sessionId: string): KcSocket {
  nextId += 1;
  const socket = {
    id: `socket-${nextId}`,
    data: {
      user: { sessionId, userId, username: userId, displayName: userId, chefId: "onion" },
      sessionId,
      token: "t",
    },
  };
  return socket as unknown as KcSocket;
}

function expectSizes(registry: ConnectionRegistry, live: number): void {
  expect(registry.size()).toBe(live);
  expect(registry.sessionCount()).toBe(live);
  expect(registry.all()).toHaveLength(live);
}

describe("ConnectionRegistry", () => {
  it("registers a socket and finds it by user and by session", () => {
    const registry = new ConnectionRegistry();
    const a = fakeSocket("u1", "s1");
    expect(registry.register(a)).toBeUndefined();
    expect(registry.current("u1")).toBe(a);
    expect(registry.isCurrent(a)).toBe(true);
    expect(registry.bySession("s1")).toBe(a);
    expectSizes(registry, 1);
  });

  it("replaces a user's socket and treats the old socket's disconnect as stale", () => {
    const registry = new ConnectionRegistry();
    const first = fakeSocket("u1", "s1");
    const second = fakeSocket("u1", "s2");
    registry.register(first);
    expect(registry.register(second)).toBe(first);
    expect(registry.isCurrent(first)).toBe(false);
    expect(registry.bySession("s1")).toBeUndefined();
    expect(registry.bySession("s2")).toBe(second);
    expectSizes(registry, 1);

    expect(registry.unregister(first)).toBe(false);
    expect(registry.current("u1")).toBe(second);
    expectSizes(registry, 1);

    expect(registry.unregister(second)).toBe(true);
    expect(registry.unregister(second)).toBe(false);
    expectSizes(registry, 0);
  });

  it("replaces a socket of the same session without losing the session entry", () => {
    const registry = new ConnectionRegistry();
    const first = fakeSocket("u1", "s1");
    const second = fakeSocket("u1", "s1");
    registry.register(first);
    registry.register(second);
    expect(registry.bySession("s1")).toBe(second);
    expect(registry.unregister(first)).toBe(false);
    expect(registry.bySession("s1")).toBe(second);
    expectSizes(registry, 1);
  });

  it("registering the current socket again changes nothing", () => {
    const registry = new ConnectionRegistry();
    const a = fakeSocket("u1", "s1");
    registry.register(a);
    expect(registry.register(a)).toBeUndefined();
    expectSizes(registry, 1);
  });

  it("keeps users apart and returns to empty after any sequence", () => {
    const registry = new ConnectionRegistry();
    const sockets = [
      fakeSocket("u1", "s1"),
      fakeSocket("u2", "s2"),
      fakeSocket("u1", "s3"),
      fakeSocket("u2", "s2"),
      fakeSocket("u3", "s4"),
    ];
    for (const socket of sockets) registry.register(socket);
    expectSizes(registry, 3);
    // Disconnects in any order, stale ones included.
    for (const socket of [...sockets].reverse()) registry.unregister(socket);
    expectSizes(registry, 0);
    expect(registry.unregister(fakeSocket("u9", "s9"))).toBe(false);
  });
});
