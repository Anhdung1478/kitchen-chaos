import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { DIMENSIONS } from "@kc/game-renderer";
import { Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createBlockoutLookup } from "./blockoutLookup";

const level = loadLevel(getLevel("starter-kitchen"), 2);

describe("createBlockoutLookup", () => {
  it("gives a cached box proxy at the station's tile, frozen at its world transform", () => {
    const lookup = createBlockoutLookup(level);
    const s = level.stations[0];
    if (s === undefined) throw new Error("no station");
    const proxy = lookup.stationProxy(s.id);
    expect(proxy).toBeInstanceOf(Mesh);
    expect(lookup.stationProxy(s.id)).toBe(proxy);
    expect(proxy?.parent).toBeNull();
    expect(proxy?.matrixAutoUpdate).toBe(false);
    if (proxy === null) throw new Error("no proxy");
    const p = new Vector3().setFromMatrixPosition(proxy.matrixWorld);
    expect(p.toArray()).toEqual([s.x + 0.5, DIMENSIONS.counterTop / 2, s.y + 0.5]);
    expect(lookup.stationProxy(9999)).toBeNull();
    lookup.dispose();
  });

  it("anchors items on the counter top and rings above it; no item objects", () => {
    const lookup = createBlockoutLookup(level);
    const s = level.stations[3];
    if (s === undefined) throw new Error("no station");
    expect(lookup.itemAnchor(s.id, new Vector3()).toArray()).toEqual([
      s.x + 0.5,
      DIMENSIONS.counterTop,
      s.y + 0.5,
    ]);
    const ring = lookup.ringAnchor(s.id, new Vector3());
    expect(ring.y).toBeGreaterThan(DIMENSIONS.counterTop);
    expect([ring.x, ring.z]).toEqual([s.x + 0.5, s.y + 0.5]);
    expect(lookup.itemObject(1)).toBeNull();
    lookup.dispose();
  });
});
