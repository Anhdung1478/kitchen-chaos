import { describe, expect, it } from "vitest";
import * as shared from "./index";
import type { ClientToServerEvents, ServerToClientEvents } from "./index";

describe("@kc/shared", () => {
  it("exports the simulation tick rate", () => {
    expect(shared.TICK_RATE).toBe(60);
  });

  it("exports a payload schema for every socket event", () => {
    const clientEvents: (keyof ClientToServerEvents)[] = [
      "room:create",
      "room:join",
      "room:leave",
      "room:setReady",
      "room:setChef",
      "room:setLevel",
      "room:start",
      "room:restart",
      "room:backToLobby",
      "room:resync",
      "match:input",
    ];
    const serverEvents: (keyof ServerToClientEvents)[] = [
      "room:state",
      "room:levelChanged",
      "room:closed",
      "room:none",
      "session:replaced",
      "session:expired",
      "match:start",
      "match:snap",
      "match:events",
      "match:end",
      "match:saved",
    ];
    const clientSchemas = {
      ...shared.roomClientPayloadSchemas,
      ...shared.matchClientPayloadSchemas,
    };
    const serverSchemas = {
      ...shared.roomServerPayloadSchemas,
      ...shared.matchServerPayloadSchemas,
    };
    expect(Object.keys(clientSchemas).sort()).toEqual([...clientEvents].sort());
    expect(Object.keys(serverSchemas).sort()).toEqual([...serverEvents].sort());
  });
});
