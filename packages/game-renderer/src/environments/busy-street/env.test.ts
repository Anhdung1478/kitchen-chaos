import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { expectEnvRespectsGrid } from "../env-guard";
import { fixtureLayoutOf } from "../fixtures";

const kits: RendererKit[] = [];
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

describe("env:busy-street", () => {
  it("leaves the play field free", () => {
    const kit = createRendererKit();
    kits.push(kit);
    const layout = fixtureLayoutOf("busy-street");
    const env = kit.registry.createSync("env:busy-street", { theme: "busy-street", layout });
    expect(() => expectEnvRespectsGrid(env, layout)).not.toThrow();
  });
});
