import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../kit";
import { layoutFromAscii } from "./ascii-layout";
import { inferFacing } from "./facing";
import { buildLevel } from "./level-builder";
import { joinedSide } from "./washing";

const kits: RendererKit[] = [];
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

/** The facing of the sink and the rack of a little kitchen, and the side on which each has the other. */
function pair(rows: readonly string[]) {
  const layout = layoutFromAscii("test-kitchen", rows, {});
  const of = (type: string) => {
    const s = layout.stations.find((o) => o.type === type);
    if (s === undefined) throw new Error(`no ${type}`);
    const facing = inferFacing(layout, s.x, s.y);
    return [facing, joinedSide(layout, s, facing)];
  };
  return { sink: of("sink"), rack: of("dish-rack") };
}

describe("a sink and its dish rack", () => {
  it("find each other on every side, seen from the way they face", () => {
    // Along the back wall, facing south.
    expect(pair(["####", "#KR#", "#..#"])).toEqual({ sink: [0, "right"], rack: [0, "left"] });
    expect(pair(["####", "#RK#", "#..#"])).toEqual({ sink: [0, "left"], rack: [0, "right"] });
    // Along the front wall, facing north: left and right change places.
    expect(pair(["#..#", "#KR#", "####"])).toEqual({ sink: [2, "left"], rack: [2, "right"] });
    // Along the right wall, facing west.
    expect(pair(["#.K#", "#.R#", "####"])).toEqual({ sink: [3, "right"], rack: [3, "left"] });
    // Along the left wall, facing east.
    expect(pair(["#K.#", "#R.#", "####"])).toEqual({ sink: [1, "left"], rack: [1, "right"] });
  });

  it("face the same way where the rack could face another", () => {
    // The end of a row: the rack has floor to the south and to the east, and its sink looks north.
    expect(pair(["#..#", "#KR.", "##.#"])).toEqual({ sink: [2, "left"], rack: [2, "right"] });
  });

  it("turn a corner where they must", () => {
    // The sink looks west; the rack under it has floor only to the south.
    expect(pair(["..K#", "##R#", "##.#"])).toEqual({ sink: [3, "right"], rack: [0, "back"] });
  });

  it("stand alone when nothing is beside them", () => {
    expect(pair(["K.R", "..."])).toEqual({ sink: [0, undefined], rack: [0, undefined] });
    const layout = layoutFromAscii("test-kitchen", ["KC", ".."], {});
    const counter = layout.stations[1];
    if (counter === undefined) throw new Error("no counter");
    expect(joinedSide(layout, counter, 0)).toBeUndefined();
  });

  it("are joined in a level, in the scene and in the outline", () => {
    const kit = createRendererKit();
    kits.push(kit);
    const layout = layoutFromAscii("test-kitchen", ["####", "#KR#", "#..#"], {});
    const level = buildLevel(kit, layout);
    const alone = buildLevel(kit, layoutFromAscii("test-kitchen", ["####", "#KC#", "#..#"], {}));
    const steel = (view: typeof level, id: number) =>
      (view.stationProxy(id).getObjectByName("steel") as unknown as { geometry: unknown }).geometry;
    expect(steel(level, 1)).toBe(kit.geometries.peek("station:sink|test-kitchen|right|steel"));
    expect(steel(level, 2)).toBe(kit.geometries.peek("station:dish-rack|test-kitchen|left|steel"));
    expect(steel(alone, 1)).toBe(kit.geometries.peek("station:sink|test-kitchen|steel"));
  });
});
