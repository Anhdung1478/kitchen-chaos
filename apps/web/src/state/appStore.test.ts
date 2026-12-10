import { beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "./appStore";

describe("useAppStore", () => {
  beforeEach(() => {
    useAppStore.setState({ serverStatus: "checking" });
  });

  it("starts with the server status 'checking'", () => {
    expect(useAppStore.getState().serverStatus).toBe("checking");
  });

  it("setServerStatus updates the status", () => {
    useAppStore.getState().setServerStatus("online");
    expect(useAppStore.getState().serverStatus).toBe("online");
    useAppStore.getState().setServerStatus("offline");
    expect(useAppStore.getState().serverStatus).toBe("offline");
  });
});
