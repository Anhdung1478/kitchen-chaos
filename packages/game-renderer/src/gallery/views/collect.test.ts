import { describe, expect, it } from "vitest";
import { Box3 } from "three";
import { collectViews } from "./collect";
import { preset } from "./preset";
import type { GalleryView } from "./types";

const make = (name: string, presetNames: string[] = [`${name}-a`]): GalleryView => ({
  name,
  presets: presetNames.map((p) => preset(name, p, { px: 50 })),
  build: () => Promise.resolve(new Box3()),
});

describe("collectViews", () => {
  it("puts the grid first and sorts the rest by name", () => {
    const views = collectViews({
      "./zeta.view.ts": { view: make("zeta") },
      "./grid.view.ts": { view: make("grid") },
      "./alpha.view.ts": { view: make("alpha") },
    });
    expect(views.map((v) => v.name)).toEqual(["grid", "alpha", "zeta"]);
  });

  it("rejects a file that exports no view, naming the file", () => {
    expect(() => collectViews({ "./oops.view.ts": { other: 1 } })).toThrow(
      /\.\/oops\.view\.ts must export a GalleryView named "view"/,
    );
    expect(() => collectViews({ "./oops.view.ts": { view: { name: "x" } } })).toThrow(
      /oops\.view\.ts/,
    );
    expect(() => collectViews({ "./oops.view.ts": null })).toThrow(/oops\.view\.ts/);
  });

  it("rejects duplicate view names", () => {
    expect(() =>
      collectViews({
        "./a.view.ts": { view: make("same", ["one"]) },
        "./b.view.ts": { view: make("same", ["two"]) },
      }),
    ).toThrow(/view name "same" is used by both \.\/a\.view\.ts and \.\/b\.view\.ts/);
  });

  it("rejects duplicate preset names, across views and inside one", () => {
    expect(() =>
      collectViews({
        "./a.view.ts": { view: make("a", ["shot"]) },
        "./b.view.ts": { view: make("b", ["shot"]) },
      }),
    ).toThrow(/preset name "shot"/);
    expect(() => collectViews({ "./a.view.ts": { view: make("a", ["x", "x"]) } })).toThrow(
      /preset name "x"/,
    );
  });
});

describe("preset", () => {
  it("always names the view and writes t", () => {
    expect(preset("grid", "x", { px: 50 }).params).toBe("?view=grid&px=50&t=0");
    expect(
      preset("fx", "y", { t: 1.5, theme: "night-market" }, { width: 800, height: 600 }),
    ).toEqual({
      name: "y",
      params: "?view=fx&theme=night-market&t=1.5",
      width: 800,
      height: 600,
    });
  });
});
