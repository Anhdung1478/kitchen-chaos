import { getLevel } from "@kc/game-content";
import { loadLevel, type ThrowAimInput } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import { PLAYER_FLAG, type ItemSnap } from "../../net/protocol";
import { makeItemSnap } from "../testing/snapshots";
import { throwTakerFor } from "./throwTaker";

/** Slot 0 stands at (x, y) on the stage with an ingredient; what else lies about is in `more`. */
function taker(
  id: string,
  [x, y, facing]: [number, number, number],
  def = "pork",
  more: ItemSnap[] = [],
  chefs: ThrowAimInput["chefs"] = [],
) {
  const level = loadLevel(getLevel(id), 2);
  const items = [makeItemSnap(90, { t: "held", slot: 0 }, { def, state: "raw" }), ...more];
  const end = throwTakerFor({
    slot: 0,
    body: { x, y, facing, vx: 0, vy: 0, dashTicks: 0, dashCooldownTicks: 0 },
    level,
    items: new Map(items.map((i) => [i.id, i])),
    stations: new Map(),
    chefs,
  });
  if (end === null) return null;
  if (end.by === "chef") return `chef ${end.slot}`;
  const s = level.stations[end.stationId - 1];
  return `${s?.type} (${s?.x},${s?.y})`;
}

const [RIGHT, DOWN, LEFT, UP] = [0, 64, 128, 192];

describe("throwTakerFor", () => {
  it("names a teammate who would catch it, however near", () => {
    const mate = { slot: 1, x: 5.5, y: 2.5, facing: LEFT, flags: PLAYER_FLAG.connected };
    // Facing as the view has it, in bytes.
    expect(taker("starter-kitchen", [3.5, 2.5, RIGHT], "pork", [], [mate])).toBe("chef 1");
  });

  it("names a board that would take it, and none that refuses it", () => {
    expect(taker("starter-kitchen", [3.5, 4.5, LEFT])).toBe("board (1,4)");
    expect(taker("starter-kitchen", [3.5, 4.5, LEFT], "rice")).toBeNull();
  });

  it("names nothing within E's reach", () => {
    expect(taker("starter-kitchen", [2.4, 4.5, LEFT])).toBeNull();
  });

  it("names no crate", () => {
    expect(taker("starter-kitchen", [3.5, 4.5, UP])).toBeNull();
  });

  it("names a counter across the water, and none on this side of it", () => {
    expect(taker("wide-water", [4.5, 6.5, RIGHT], "rice")).toBe("counter (9,6)");
    expect(taker("starter-kitchen", [5.5, 6.5, DOWN])).toBeNull();
  });

  it("names no dish rack and no stack of plates", () => {
    expect(taker("starter-kitchen", [3.5, 6.5, DOWN])).toBeNull();
    expect(taker("starter-kitchen", [2.5, 6.5, DOWN])).toBeNull();
  });

  it("names a counter with a pan on it that would take it", () => {
    const pan = makeItemSnap(91, { t: "station", id: 0 }, { def: "pan" });
    const level = loadLevel(getLevel("starter-kitchen"), 2);
    const counter = level.stations.find((s) => s.x === 5 && s.y === 8);
    pan.loc = { t: "station", id: counter?.id ?? 0 };
    expect(taker("starter-kitchen", [5.5, 6.5, DOWN], "egg", [pan])).toBe("counter (5,8)");
  });

  it("names nothing for a miss", () => {
    expect(taker("starter-kitchen", [4.5, 2.5, RIGHT])).toBeNull();
  });
});
