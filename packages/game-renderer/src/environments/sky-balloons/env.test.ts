import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { expectEnvRespectsGrid } from "../env-guard";
import { fixtureLayoutOf } from "../fixtures";

const kits: RendererKit[] = [];
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

describe("env:sky-balloons", () => {
  it("leaves the play field free", () => {
    const kit = createRendererKit();
    kits.push(kit);
    const layout = fixtureLayoutOf("sky-balloons");
    const env = kit.registry.createSync("env:sky-balloons", { theme: "sky-balloons", layout });
    expect(() => expectEnvRespectsGrid(env, layout)).not.toThrow();
  });
});
