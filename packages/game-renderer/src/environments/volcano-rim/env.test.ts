import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { expectEnvRespectsGrid } from "../env-guard";
import { fixtureLayoutOf } from "../fixtures";

const kits: RendererKit[] = [];
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

describe("env:volcano-rim", () => {
  it("leaves the play field free", () => {
    const kit = createRendererKit();
    kits.push(kit);
    const layout = fixtureLayoutOf("volcano-rim");
    const env = kit.registry.createSync("env:volcano-rim", { theme: "volcano-rim", layout });
    expect(() => expectEnvRespectsGrid(env, layout)).not.toThrow();
  });
});
