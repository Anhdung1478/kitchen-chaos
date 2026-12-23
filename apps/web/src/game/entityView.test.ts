import { getLevel } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CookingMethod,
  EnvSnap,
  IngredientState,
  ItemLoc,
  ItemSnap,
  OrderSnap,
  PlayerSnap,
  Snapshot,
  StationSnap,
} from "../net/protocol";
import { MatchStartSchema, PLAYER_FLAG, SnapshotSchema } from "../net/protocol";
import {
  EntityView,
  type ApplyResult,
  type ItemView,
  type OrderView,
  type PlayerView,
  type StationView,
} from "./entityView";
import {
  makeDelta,
  makeItemSnap,
  makeKeyframe,
  makeMatchStart,
  makeOrderSnap,
  makePlayerSnap,
  makeStationSnap,
  makeStations,
  TEST_USER_IDS,
} from "./testing/snapshots";

const held = (slot: number): ItemLoc => ({ t: "held", slot });
const onStation = (id: number): ItemLoc => ({ t: "station", id });
const inside = (item: number, index: number): ItemLoc => ({ t: "in", item, index });
const floor = (x: number, y: number): ItemLoc => ({ t: "floor", x, y });
const flying = (x: number, y: number, dx: number, dy: number): ItemLoc => ({
  t: "fly",
  x,
  y,
  dx,
  dy,
});

function newView(): EntityView {
  return new EntityView(makeStations());
}

function viewAfter(...snapshots: Snapshot[]): EntityView {
  const view = newView();
  for (const s of snapshots) view.apply(s);
  return view;
}

const ids = (items: readonly ItemView[]): number[] => items.map((i) => i.id);

describe("EntityView before the first keyframe", () => {
  it("starts empty with the level's stations at rest", () => {
    const view = newView();
    expect(view.hasKeyframe).toBe(false);
    expect(view.tick).toBe(-1);
    expect(view.players.size).toBe(0);
    expect(view.items.size).toBe(0);
    expect(view.orders).toEqual([]);
    expect(view.stations.size).toBe(12);
    expect(view.stations.get(4)).toEqual({
      id: 4,
      type: "counter",
      x: 3,
      y: 1,
      onFire: false,
      progress: 0,
      plates: 0,
      bowls: 0,
    });
  });

  it("does not apply a delta and reports it as unusable", () => {
    const view = newView();
    const r = view.apply(makeDelta(30, { items: [makeItemSnap(1, floor(150, 150))] }));
    expect(r.applied).toBe(false);
    expect(r.inconsistent).toBe("delta before keyframe");
    expect(view.items.size).toBe(0);
    expect(view.tick).toBe(-1);
    expect(view.hasKeyframe).toBe(false);
  });

  it("applies the first keyframe and reports the HUD, orders and env as changed", () => {
    const view = newView();
    const r = view.apply(makeKeyframe(0, { items: [makeItemSnap(1, floor(150, 150))] }));
    expect(r).toMatchObject({
      applied: true,
      full: true,
      inconsistent: null,
      itemsAdded: [1],
      itemsRemoved: [],
      itemsChanged: [],
      ordersChanged: true,
      envChanged: true,
      hudChanged: true,
    });
    expect(view.hasKeyframe).toBe(true);
    expect(view.tick).toBe(0);
  });
});

describe("EntityView tick ordering", () => {
  it("ignores a delta with the current tick, without calling it inconsistent", () => {
    const view = viewAfter(makeKeyframe(30));
    const r = view.apply(makeDelta(30, { items: [makeItemSnap(1, floor(150, 150))] }));
    expect(r.applied).toBe(false);
    expect(r.inconsistent).toBeNull();
    expect(view.items.size).toBe(0);
  });

  it("ignores a delta older than the current tick", () => {
    const view = viewAfter(makeKeyframe(30), makeDelta(33, { score: 10 }));
    const r = view.apply(makeDelta(31, { score: 99, items: [makeItemSnap(1, floor(150, 150))] }));
    expect(r.applied).toBe(false);
    expect(r.inconsistent).toBeNull();
    expect(view.tick).toBe(33);
    expect(view.score).toBe(10);
    expect(view.items.size).toBe(0);
  });

  it("always applies a keyframe, even one that is not newer", () => {
    const view = viewAfter(makeKeyframe(30), makeDelta(33));
    const r = view.apply(makeKeyframe(33, { score: 50 }));
    expect(r.applied).toBe(true);
    expect(view.score).toBe(50);
  });
});

describe("EntityView items", () => {
  const three = [
    makeItemSnap(1, floor(150, 150)),
    makeItemSnap(2, onStation(3)),
    makeItemSnap(3, held(0)),
  ];

  it("removes and adds items from a delta", () => {
    const view = viewAfter(makeKeyframe(10, { items: three }));
    const r = view.apply(
      makeDelta(13, {
        removedItems: [2],
        items: [makeItemSnap(4, onStation(5), { def: "plate" })],
      }),
    );
    expect(view.items.size).toBe(3);
    expect(r.itemsRemoved).toEqual([2]);
    expect(r.itemsAdded).toEqual([4]);
    expect(r.itemsChanged).toEqual([]);
    expect(view.items.has(2)).toBe(false);
    expect(view.itemSnaps.has(2)).toBe(false);
    expect(view.onStation(3)).toBeNull();
    expect(view.onStation(5)?.def).toBe("plate");
  });

  it("reports an item as changed only when a field differs", () => {
    const view = viewAfter(makeKeyframe(10, { items: three }));
    const before = view.items.get(2);
    const r1 = view.apply(
      makeDelta(13, { items: [makeItemSnap(2, onStation(3), { progress: 40 })] }),
    );
    expect(r1.itemsChanged).toEqual([2]);
    expect(view.items.get(2)?.progress).toBe(40);
    expect(view.items.get(2)).not.toBe(before);
    const after = view.items.get(2);
    const r2 = view.apply(
      makeDelta(16, { items: [makeItemSnap(2, onStation(3), { progress: 40 })] }),
    );
    expect(r2.applied).toBe(true);
    expect(r2.itemsChanged).toEqual([]);
    expect(view.items.get(2)).toBe(after);
  });

  it("treats an absent optional field as 0 / none, so dropping it is a change", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        items: [
          makeItemSnap(1, onStation(2), { state: "chopped", method: "fry", progress: 20, burn: 5 }),
        ],
      }),
    );
    expect(view.items.get(1)).toMatchObject({
      state: "chopped",
      method: "fry",
      progress: 20,
      burn: 5,
    });
    const r = view.apply(makeDelta(13, { items: [makeItemSnap(1, onStation(2))] }));
    expect(r.itemsChanged).toEqual([1]);
    expect(view.items.get(1)).toMatchObject({
      state: null,
      method: null,
      progress: 0,
      burn: 0,
      stack: null,
    });
  });

  it("ignores an unknown removed id", () => {
    const view = viewAfter(makeKeyframe(10, { items: three }));
    const r = view.apply(makeDelta(13, { removedItems: [999] }));
    expect(r.applied).toBe(true);
    expect(r.inconsistent).toBeNull();
    expect(r.itemsRemoved).toEqual([]);
    expect(view.items.size).toBe(3);
  });

  it("keeps the exact last ItemSnap per id, and a keyframe without it removes it", () => {
    const view = viewAfter(makeKeyframe(10, { items: three }));
    const snap = makeItemSnap(1, floor(150, 150));
    view.apply(makeDelta(13, { items: [snap] }));
    expect(view.itemSnaps.get(1)).toBe(snap);
    const r = view.apply(makeKeyframe(16, { items: [three[1]!, three[2]!] }));
    expect(view.itemSnaps.has(1)).toBe(false);
    expect(view.items.has(1)).toBe(false);
    expect(r.itemsRemoved).toEqual([1]);
    expect(r.itemsAdded).toEqual([]);
  });

  it("converts floor and flying positions to tiles", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        items: [makeItemSnap(1, floor(350, 420)), makeItemSnap(2, flying(410, 275, 800, -400))],
      }),
    );
    expect(view.items.get(1)?.loc).toEqual({ t: "floor", x: 3.5, y: 4.2 });
    expect(view.items.get(2)?.loc).toEqual({ t: "fly", x: 4.1, y: 2.75, dx: 8, dy: -4 });
    expect(ids(view.floorItems())).toEqual([1]);
    expect(ids(view.flyingItems())).toEqual([2]);
  });

  it("copies a dirty stack's counts", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        items: [makeItemSnap(1, held(0), { def: "dirty-stack", stack: { plates: 2, bowls: 1 } })],
      }),
    );
    expect(view.heldBy(0)?.stack).toEqual({ plates: 2, bowls: 1 });
  });

  it("follows an item from a hand to a station", () => {
    const view = viewAfter(makeKeyframe(10, { items: [makeItemSnap(5, held(1))] }));
    expect(view.heldBy(1)?.id).toBe(5);
    view.apply(makeDelta(13, { items: [makeItemSnap(5, onStation(9))] }));
    expect(view.heldBy(1)).toBeNull();
    expect(view.onStation(9)?.id).toBe(5);
  });

  it("sorts a container's contents by index when they arrive out of order", () => {
    const plate = makeItemSnap(1, onStation(2), { def: "plate" });
    const view = viewAfter(
      makeKeyframe(10, {
        items: [
          plate,
          makeItemSnap(4, inside(1, 2)),
          makeItemSnap(2, inside(1, 0)),
          makeItemSnap(3, inside(1, 1)),
        ],
      }),
    );
    expect(ids(view.contentsOf(1))).toEqual([2, 3, 4]);
    view.apply(makeDelta(13, { items: [makeItemSnap(5, inside(1, 1))], removedItems: [3] }));
    expect(ids(view.contentsOf(1))).toEqual([2, 5, 4]);
    expect(view.contentsOf(99)).toEqual([]);
    expect(view.contentsOf(2)).toEqual([]);
  });

  it("moves items between every kind of holder in one delta", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        items: [
          makeItemSnap(1, held(0)),
          makeItemSnap(2, onStation(3)),
          makeItemSnap(3, onStation(4), { def: "plate" }),
          makeItemSnap(4, inside(3, 0)),
          makeItemSnap(5, floor(650, 250)),
          makeItemSnap(6, flying(300, 300, 800, 0)),
        ],
      }),
    );
    const r = view.apply(
      makeDelta(13, {
        items: [
          makeItemSnap(1, onStation(5)), // hand → station
          makeItemSnap(2, held(0)), // station → hand
          makeItemSnap(4, floor(150, 350)), // container → floor
          makeItemSnap(5, inside(3, 0)), // floor → container
          makeItemSnap(6, held(1)), // flying → caught
        ],
      }),
    );
    expect(r.inconsistent).toBeNull();
    expect([...r.itemsChanged].sort()).toEqual([1, 2, 4, 5, 6]);
    expect(view.heldBy(0)?.id).toBe(2);
    expect(view.heldBy(1)?.id).toBe(6);
    expect(view.onStation(3)).toBeNull();
    expect(view.onStation(5)?.id).toBe(1);
    expect(view.onStation(4)?.id).toBe(3);
    expect(ids(view.contentsOf(3))).toEqual([5]);
    expect(ids(view.floorItems())).toEqual([4]);
    expect(view.flyingItems()).toEqual([]);
  });

  it("keeps the object of every item that did not change, and the lists that did not change", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        items: [
          makeItemSnap(1, onStation(2), { def: "plate" }),
          makeItemSnap(2, inside(1, 0)),
          makeItemSnap(3, floor(150, 150)),
          makeItemSnap(4, held(0)),
        ],
      }),
    );
    const plate = view.items.get(1);
    const contents = view.contentsOf(1);
    const floorList = view.floorItems();
    const tomato = view.items.get(4);
    view.apply(makeDelta(13, { items: [makeItemSnap(4, held(0), { state: "chopped" })] }));
    expect(view.items.get(1)).toBe(plate);
    expect(view.contentsOf(1)).toBe(contents);
    expect(view.floorItems()).toBe(floorList);
    expect(view.items.get(4)).not.toBe(tomato);
    expect(tomato?.state).toBeNull(); // a handed-out object is never mutated
    view.apply(makeDelta(16, { items: [makeItemSnap(2, inside(1, 0), { progress: 50 })] }));
    expect(view.contentsOf(1)).not.toBe(contents);
    expect(contents[0]?.progress).toBe(0);
    expect(view.contentsOf(1)[0]?.progress).toBe(50);
  });
});

describe("EntityView consistency checks", () => {
  it("reports an item inside a missing container", () => {
    const view = viewAfter(makeKeyframe(10));
    const r = view.apply(makeDelta(13, { items: [makeItemSnap(1, inside(77, 0))] }));
    expect(r.applied).toBe(true);
    expect(r.inconsistent).not.toBeNull();
  });

  it("reports an item inside itself", () => {
    const view = viewAfter(makeKeyframe(10));
    expect(
      view.apply(makeDelta(13, { items: [makeItemSnap(1, inside(1, 0))] })).inconsistent,
    ).not.toBeNull();
  });

  it("reports an item inside one of its own contents", () => {
    const view = viewAfter(makeKeyframe(10));
    const r = view.apply(
      makeDelta(13, {
        items: [
          makeItemSnap(1, inside(2, 0), { def: "pot" }),
          makeItemSnap(2, inside(1, 0), { def: "plate" }),
        ],
      }),
    );
    expect(r.inconsistent).not.toBeNull();
  });

  it("reports an item held by a slot that is not in the match, and keeps the data as received", () => {
    const view = viewAfter(makeKeyframe(10, { items: [makeItemSnap(2, floor(150, 150))] }));
    const r = view.apply(makeDelta(13, { items: [makeItemSnap(1, held(3))] }));
    expect(r).toMatchObject({
      applied: true,
      inconsistent: "item 1 held by absent slot 3",
      newlyInconsistent: true,
      itemsAdded: [1],
    });
    expect(view.tick).toBe(13);
    expect([...view.players.keys()]).toEqual([0, 1]);
    expect(view.items.get(1)?.loc).toEqual({ t: "held", slot: 3 });
    expect(view.heldBy(3)?.id).toBe(1);
    expect(view.items.get(2)?.loc).toEqual({ t: "floor", x: 1.5, y: 1.5 });
    expect(ids(view.floorItems())).toEqual([2]);
  });

  it("reports an item on a station that does not exist", () => {
    const view = viewAfter(makeKeyframe(10));
    expect(
      view.apply(makeDelta(13, { items: [makeItemSnap(1, onStation(40))] })).inconsistent,
    ).not.toBeNull();
  });

  it("reports two items in one hand and two items on one station", () => {
    const view = viewAfter(
      makeKeyframe(10, { items: [makeItemSnap(1, held(0)), makeItemSnap(2, onStation(3))] }),
    );
    expect(
      view.apply(makeDelta(13, { items: [makeItemSnap(3, held(0))] })).inconsistent,
    ).not.toBeNull();
    const other = viewAfter(makeKeyframe(10, { items: [makeItemSnap(2, onStation(3))] }));
    expect(
      other.apply(makeDelta(13, { items: [makeItemSnap(3, onStation(3))] })).inconsistent,
    ).not.toBeNull();
  });

  it("reports a StationSnap for a station the level does not have", () => {
    const view = viewAfter(makeKeyframe(10));
    expect(
      view.apply(makeDelta(13, { stations: [makeStationSnap(40, { onFire: true })] })).inconsistent,
    ).not.toBeNull();
  });

  it("is consistent again once a keyframe repairs the state", () => {
    const view = viewAfter(makeKeyframe(10));
    const bad = view.apply(makeDelta(13, { items: [makeItemSnap(1, inside(77, 0))] }));
    expect(bad.inconsistent).toBe("item 1 in missing item 77");
    expect(view.items.get(1)?.loc).toEqual({ t: "in", item: 77, index: 0 });
    expect(view.contentsOf(77)).toEqual([]);
    expect(view.floorItems()).toEqual([]);
    const r = view.apply(makeKeyframe(16, { items: [makeItemSnap(1, floor(150, 150))] }));
    expect(r).toMatchObject({
      applied: true,
      inconsistent: null,
      newlyInconsistent: false,
      itemsAdded: [],
      itemsRemoved: [],
      itemsChanged: [1],
    });
    expect([...view.items.keys()]).toEqual([1]);
    expect(view.items.get(1)?.loc).toEqual({ t: "floor", x: 1.5, y: 1.5 });
    expect(view.itemSnaps.get(1)?.loc).toEqual({ t: "floor", x: 150, y: 150 });
    expect(ids(view.floorItems())).toEqual([1]);
    expect(view.contentsOf(77)).toEqual([]);
    expect(view.tick).toBe(16);
  });

  it("reports a player who left while still holding an item", () => {
    const view = viewAfter(makeKeyframe(10, { items: [makeItemSnap(1, held(1))] }));
    const r = view.apply(makeDelta(13, { players: [makePlayerSnap(0)] }));
    expect(r.inconsistent).toBe("item 1 held by absent slot 1");
    expect(view.players.has(1)).toBe(false);
    expect(view.ownSnap(1)).toBeNull();
    expect(view.items.get(1)?.loc).toEqual({ t: "held", slot: 1 });
  });
});

describe("EntityView inconsistent signal", () => {
  it("says a delta before the first keyframe is not corruption", () => {
    const r = newView().apply(makeDelta(30));
    expect(r).toMatchObject({
      applied: false,
      inconsistent: "delta before keyframe",
      newlyInconsistent: false,
    });
  });

  it("flags only the first report until the state is consistent again", () => {
    const view = viewAfter(makeKeyframe(10, { items: [makeItemSnap(1, held(0))] }));
    const first = view.apply(makeDelta(13, { items: [makeItemSnap(2, held(0))] }));
    expect(first).toMatchObject({
      inconsistent: "slot 0 holds two items",
      newlyInconsistent: true,
    });
    const again = view.apply(makeDelta(16, { score: 5 }));
    expect(again).toMatchObject({
      inconsistent: "slot 0 holds two items",
      newlyInconsistent: false,
    });
    const ignored = view.apply(makeDelta(16));
    expect(ignored).toMatchObject({ applied: false, inconsistent: null, newlyInconsistent: false });
    const other = view.apply(makeDelta(19, { items: [makeItemSnap(3, inside(50, 0))] }));
    expect(other.inconsistent).toBe("slot 0 holds two items");
    expect(other.newlyInconsistent).toBe(false);
    // A delta that happens to clear every problem is a consistent state too.
    const healed = view.apply(
      makeDelta(22, { items: [makeItemSnap(2, floor(150, 150))], removedItems: [3] }),
    );
    expect(healed).toMatchObject({ inconsistent: null, newlyInconsistent: false });
    const next = view.apply(makeDelta(25, { items: [makeItemSnap(4, onStation(99))] }));
    expect(next).toMatchObject({
      inconsistent: "item 4 on unknown station 99",
      newlyInconsistent: true,
    });
    const repaired = view.apply(makeKeyframe(25));
    expect(repaired).toMatchObject({ inconsistent: null, newlyInconsistent: false });
    const later = view.apply(makeDelta(28, { items: [makeItemSnap(5, held(3))] }));
    expect(later.newlyInconsistent).toBe(true);
  });
});

describe("EntityView resync keyframes", () => {
  // The server's last commit (tick 10): what every delta is computed against.
  const committed = makeKeyframe(10, {
    players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(2)],
    items: [
      makeItemSnap(1, held(0)),
      makeItemSnap(2, onStation(3), { def: "plate" }),
      makeItemSnap(3, inside(2, 0)),
      makeItemSnap(4, floor(450, 150)),
    ],
    stations: [makeStationSnap(3), makeStationSnap(5, { onFire: true, progress: 10 })],
    orders: [makeOrderSnap(1, { timeLeft: 50 })],
    env: [{ id: "gangplank", phase: 0, since: 0 }],
  });
  // A corrupt delta at tick 13 (item 5 lands in slot 0's full hand).
  const corrupt = makeDelta(13, {
    players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(2)],
    items: [makeItemSnap(5, held(0))],
  });
  // The true state at tick 13, sent as a resync keyframe outside the commit rhythm (not committed).
  const resync = makeKeyframe(13, {
    timeLeft: 230,
    score: 40,
    combo: 2,
    players: [makePlayerSnap(0, { x: 160 }), makePlayerSnap(1)],
    items: [
      makeItemSnap(1, onStation(6)),
      makeItemSnap(2, onStation(3), { def: "plate" }),
      makeItemSnap(3, inside(2, 0), { state: "chopped" }),
      makeItemSnap(5, held(0)),
    ],
    stations: [makeStationSnap(3), makeStationSnap(6, { progress: 20 })],
    orders: [makeOrderSnap(1, { timeLeft: 49.9 }), makeOrderSnap(2, { timeLeft: 70 })],
    env: [{ id: "gangplank", phase: 1, since: 12 }],
  });

  function repaired(): EntityView {
    const view = viewAfter(committed);
    expect(view.apply(corrupt).newlyInconsistent).toBe(true);
    return view;
  }

  it("repairs everything with a keyframe at the same tick", () => {
    const view = repaired();
    const plate = view.items.get(2);
    const r = view.apply(resync);
    expect(r).toMatchObject({
      applied: true,
      full: true,
      inconsistent: null,
      newlyInconsistent: false,
    });
    expect(r.itemsRemoved).toEqual([4]);
    expect(r.itemsAdded).toEqual([]);
    expect(sorted(r.itemsChanged)).toEqual([1, 3]);
    expect(sorted(r.stationsChanged)).toEqual([5, 6]);
    expect(r.ordersChanged).toBe(true);
    expect(r.envChanged).toBe(true);
    expect(r.hudChanged).toBe(true);
    expect(view.tick).toBe(13);
    expect([view.timeLeft, view.score, view.combo]).toEqual([230, 40, 2]);
    expect([...view.players.values()]).toEqual([
      { slot: 0, x: 1.6, y: 2.5, facing: 0, flags: PLAYER_FLAG.connected, connected: true },
      { slot: 1, x: 2.5, y: 2.5, facing: 0, flags: PLAYER_FLAG.connected, connected: true },
    ]);
    expect(sorted(view.items.keys())).toEqual([1, 2, 3, 5]);
    expect(view.items.get(2)).toBe(plate);
    expect(view.heldBy(0)?.id).toBe(5);
    expect(view.onStation(6)?.id).toBe(1);
    expect(view.onStation(3)?.id).toBe(2);
    expect(view.contentsOf(2).map((i) => [i.id, i.state])).toEqual([[3, "chopped"]]);
    expect(view.floorItems()).toEqual([]);
    expect(view.stations.get(5)).toMatchObject({ onFire: false, progress: 0 });
    expect(view.stations.get(6)).toMatchObject({ onFire: false, progress: 20 });
    expect(view.stationSnaps.has(5)).toBe(false);
    expect(view.orders).toEqual([
      { id: 1, recipeId: "banh-mi", duration: 60, expiresAtTick: 10 + 3000 },
      { id: 2, recipeId: "banh-mi", duration: 60, expiresAtTick: 13 + 4200 },
    ]);
    expect([...view.env.values()]).toEqual([{ id: "gangplank", phase: 1, since: 12 }]);
  });

  it("applies a later delta computed against the server's older commit", () => {
    const view = repaired();
    view.apply(resync);
    const one = view.items.get(1);
    // Against the tick-10 commit: item 4 removed, items 1, 3 and 5 dirty, stations 5 and 6 dirty,
    // the order list and env differ. Item 6 is new since the resync.
    const r = view.apply(
      makeDelta(16, {
        timeLeft: 230,
        score: 40,
        combo: 2,
        players: [makePlayerSnap(0, { x: 160 }), makePlayerSnap(1)],
        items: [
          makeItemSnap(1, onStation(6)),
          makeItemSnap(3, inside(2, 0), { state: "chopped", progress: 30 }),
          makeItemSnap(5, held(0)),
          makeItemSnap(6, floor(250, 350)),
        ],
        removedItems: [4],
        stations: [makeStationSnap(5), makeStationSnap(6, { progress: 20 })],
        orders: [makeOrderSnap(1, { timeLeft: 49.8 }), makeOrderSnap(2, { timeLeft: 69.9 })],
        env: [{ id: "gangplank", phase: 1, since: 12 }],
      }),
    );
    expect(r).toMatchObject({
      applied: true,
      inconsistent: null,
      itemsAdded: [6],
      itemsRemoved: [],
      itemsChanged: [3],
      stationsChanged: [],
      ordersChanged: false,
      envChanged: false,
      hudChanged: false,
    });
    expect(view.items.get(1)).toBe(one);
    expect(view.items.get(3)?.progress).toBe(30);
    expect(ids(view.floorItems())).toEqual([6]);
    expect(sorted(view.items.keys())).toEqual([1, 2, 3, 5, 6]);
  });

  it("replaces everything and moves the tick back for a keyframe with a lower tick", () => {
    const view = viewAfter(committed, makeDelta(300, { score: 90 }));
    const r = view.apply(
      makeKeyframe(4, { items: [makeItemSnap(1, floor(150, 150))], score: 0, timeLeft: 240 }),
    );
    expect(r).toMatchObject({ applied: true, inconsistent: null, itemsChanged: [1] });
    expect(sorted(r.itemsRemoved)).toEqual([2, 3, 4]);
    expect(view.tick).toBe(4);
    expect(view.score).toBe(0);
    expect([...view.players.keys()]).toEqual([0, 1]);
    expect(sorted(view.items.keys())).toEqual([1]);
    expect(view.heldBy(0)).toBeNull();
    expect(view.orders).toEqual([]);
    expect(view.env.size).toBe(0);
    expect([...view.stations.values()].every((s) => !s.onFire && s.progress === 0)).toBe(true);
    expect(view.apply(makeDelta(4)).applied).toBe(false);
    expect(view.apply(makeDelta(7, { score: 3 })).applied).toBe(true);
    expect(view.score).toBe(3);
  });
});

describe("EntityView duplicate ids in one snapshot", () => {
  // Outcome: the lists give the net effect against the state before the snapshot, each id at most
  // once; the last entry for an id wins.
  it("reports an item listed twice once, with the last entry's data", () => {
    const view = viewAfter(makeKeyframe(10, { items: [makeItemSnap(1, floor(150, 150))] }));
    const r = view.apply(
      makeDelta(13, {
        items: [
          makeItemSnap(1, floor(150, 150), { progress: 10 }),
          makeItemSnap(1, floor(150, 150), { progress: 20 }),
          makeItemSnap(2, held(0)),
          makeItemSnap(2, held(1)),
        ],
      }),
    );
    expect(r).toMatchObject({ itemsAdded: [2], itemsChanged: [1], itemsRemoved: [] });
    expect(view.items.get(1)?.progress).toBe(20);
    expect(view.heldBy(0)).toBeNull();
    expect(view.heldBy(1)?.id).toBe(2);
  });

  it("reports an id both removed and listed as changed, and a twice-removed id once", () => {
    const view = viewAfter(
      makeKeyframe(10, { items: [makeItemSnap(1, floor(150, 150)), makeItemSnap(2, held(0))] }),
    );
    const r = view.apply(
      makeDelta(13, { removedItems: [1, 2, 2], items: [makeItemSnap(1, floor(150, 150))] }),
    );
    expect(r).toMatchObject({ itemsAdded: [], itemsChanged: [1], itemsRemoved: [2] });
    expect(sorted(view.items.keys())).toEqual([1]);
  });

  it("reports a station listed twice once", () => {
    const view = viewAfter(makeKeyframe(10));
    const r = view.apply(
      makeDelta(13, {
        stations: [makeStationSnap(4, { onFire: true }), makeStationSnap(4, { progress: 5 })],
      }),
    );
    expect(r.stationsChanged).toEqual([4]);
    expect(view.stations.get(4)).toMatchObject({ onFire: false, progress: 5 });
  });
});

describe("EntityView players", () => {
  it("drops a slot that a delta no longer lists", () => {
    const view = viewAfter(
      makeKeyframe(10, { players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(2)] }),
    );
    expect(view.players.has(2)).toBe(true);
    view.apply(makeDelta(13, { players: [makePlayerSnap(0), makePlayerSnap(1)] }));
    expect(view.players.has(2)).toBe(false);
    expect(view.ownSnap(2)).toBeNull();
  });

  it("drops a player who left when a keyframe no longer lists them", () => {
    const view = viewAfter(
      makeKeyframe(10, { players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(3)] }),
    );
    view.apply(makeKeyframe(300, { players: [makePlayerSnap(0), makePlayerSnap(1)] }));
    expect([...view.players.keys()]).toEqual([0, 1]);
  });

  it("converts positions to tiles and reads the connected flag", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        players: [
          makePlayerSnap(0, {
            x: 350,
            y: 420,
            facing: 200,
            flags: PLAYER_FLAG.connected | PLAYER_FLAG.moving,
          }),
          makePlayerSnap(1, { flags: PLAYER_FLAG.dashing }),
        ],
      }),
    );
    expect(view.players.get(0)).toEqual({
      slot: 0,
      x: 3.5,
      y: 4.2,
      facing: 200,
      flags: PLAYER_FLAG.connected | PLAYER_FLAG.moving,
      connected: true,
    });
    expect(view.players.get(1)?.connected).toBe(false);
  });

  it("keeps the object of a player who did not change and keeps slot order on a return", () => {
    const view = viewAfter(
      makeKeyframe(10, { players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(2)] }),
    );
    const p0 = view.players.get(0);
    const p1 = view.players.get(1);
    view.apply(
      makeDelta(13, {
        players: [makePlayerSnap(0), makePlayerSnap(1, { x: 999 }), makePlayerSnap(2)],
      }),
    );
    expect(view.players.get(0)).toBe(p0);
    expect(view.players.get(1)).not.toBe(p1);
    expect(p1?.x).toBe(2.5);
    view.apply(makeDelta(16, { players: [makePlayerSnap(0), makePlayerSnap(2)] }));
    view.apply(
      makeDelta(19, { players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(2)] }),
    );
    expect([...view.players.keys()]).toEqual([0, 1, 2]);
    expect(view.players.get(0)).toBe(p0);
  });

  it("returns the exact raw entry for reconciliation", () => {
    const own = makePlayerSnap(1, { vx: 120, vy: -40, dashT: 3, dashCd: 20 });
    const view = viewAfter(makeKeyframe(10, { players: [makePlayerSnap(0), own] }));
    expect(view.ownSnap(1)).toBe(own);
    expect(view.ownSnap(3)).toBeNull();
  });
});

describe("EntityView stations", () => {
  it("replaces a station's dynamic fields whole", () => {
    const view = viewAfter(makeKeyframe(10));
    const first = makeStationSnap(4, { onFire: true, progress: 30 });
    const r1 = view.apply(makeDelta(13, { stations: [first] }));
    expect(r1.stationsChanged).toEqual([4]);
    expect(view.stations.get(4)).toMatchObject({ onFire: true, progress: 30 });
    expect(view.stationSnaps.get(4)).toBe(first);
    const r2 = view.apply(makeDelta(16, { stations: [makeStationSnap(4)] }));
    expect(r2.stationsChanged).toEqual([4]);
    expect(view.stations.get(4)).toMatchObject({
      type: "counter",
      x: 3,
      y: 1,
      onFire: false,
      progress: 0,
    });
  });

  it("keeps an unchanged station's object and resets one a keyframe leaves out", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        stations: [makeStationSnap(1, { plates: 3 }), makeStationSnap(2, { bowls: 2 })],
      }),
    );
    const s1 = view.stations.get(1);
    const r = view.apply(makeKeyframe(300, { stations: [makeStationSnap(1, { plates: 3 })] }));
    expect(view.stations.get(1)).toBe(s1);
    expect(view.stations.get(2)?.bowls).toBe(0);
    expect(view.stationSnaps.has(2)).toBe(false);
    expect(r.stationsChanged).toEqual([2]);
  });
});

describe("EntityView orders, env and HUD", () => {
  it("keeps the orders when a delta has none and replaces them when it has some", () => {
    const view = viewAfter(makeKeyframe(10, { orders: [makeOrderSnap(1, { timeLeft: 50 })] }));
    const orders = view.orders;
    expect(orders).toEqual([
      { id: 1, recipeId: "banh-mi", duration: 60, expiresAtTick: 10 + 3000 },
    ]);
    const r1 = view.apply(makeDelta(13));
    expect(r1.ordersChanged).toBe(false);
    expect(view.orders).toBe(orders);
    const r2 = view.apply(
      makeDelta(16, {
        orders: [makeOrderSnap(1, { timeLeft: 49.9 }), makeOrderSnap(2, { timeLeft: 45.5 })],
      }),
    );
    expect(r2.ordersChanged).toBe(true);
    expect(view.orders.map((o) => o.id)).toEqual([1, 2]);
    expect(view.orders[1]?.expiresAtTick).toBe(16 + 2730);
    expect(view.orders[0]).toBe(orders[0]);
  });

  it("reports no order change when a keyframe lists the same orders", () => {
    const view = viewAfter(
      makeKeyframe(10, { orders: [makeOrderSnap(1, { timeLeft: 50 }), makeOrderSnap(2)] }),
    );
    const orders = view.orders;
    const r = view.apply(
      makeKeyframe(300, {
        orders: [makeOrderSnap(1, { timeLeft: 45.2 }), makeOrderSnap(2, { timeLeft: 55.2 })],
      }),
    );
    expect(r.ordersChanged).toBe(false);
    expect(view.orders).toBe(orders);
    const r2 = view.apply(makeKeyframe(600, { orders: [makeOrderSnap(2, { timeLeft: 50.2 })] }));
    expect(r2.ordersChanged).toBe(true);
    expect(view.orders).toEqual([orders[1]]);
    expect(view.orders[0]).toBe(orders[1]);
  });

  it("merges env entries by id from a delta and replaces them all on a keyframe", () => {
    const plank: EnvSnap = { id: "gangplank", phase: 0, since: 181 };
    const view = viewAfter(makeKeyframe(10, { env: [plank, { id: "other", phase: 0, since: 0 }] }));
    expect(view.apply(makeDelta(13)).envChanged).toBe(false);
    const r = view.apply(makeDelta(16, { env: [{ id: "gangplank", phase: 1, since: 15 }] }));
    expect(r.envChanged).toBe(true);
    expect(view.env.get("gangplank")).toEqual({ id: "gangplank", phase: 1, since: 15 });
    expect(view.env.has("other")).toBe(true);
    const same = view.env.get("gangplank");
    expect(
      view.apply(makeDelta(19, { env: [{ id: "gangplank", phase: 1, since: 15 }] })).envChanged,
    ).toBe(false);
    expect(view.env.get("gangplank")).toBe(same);
    expect(
      view.apply(makeKeyframe(300, { env: [{ id: "gangplank", phase: 1, since: 15 }] })).envChanged,
    ).toBe(true);
    expect(view.env.has("other")).toBe(false);
  });

  it("reports a HUD change only when the score, combo or displayed seconds change", () => {
    const view = viewAfter(makeKeyframe(10, { timeLeft: 100 }));
    expect(view.apply(makeDelta(13, { timeLeft: 99.9 })).hudChanged).toBe(false);
    expect(view.apply(makeDelta(16, { timeLeft: 99.0 })).hudChanged).toBe(true);
    expect(view.apply(makeDelta(19, { timeLeft: 99.0, score: 20 })).hudChanged).toBe(true);
    expect(view.apply(makeDelta(22, { timeLeft: 99.0, score: 20, combo: 2 })).hudChanged).toBe(
      true,
    );
    expect(view.apply(makeDelta(25, { timeLeft: 98.9, score: 20, combo: 2 })).hudChanged).toBe(
      false,
    );
    expect(view.timeLeft).toBe(98.9);
    expect(view.score).toBe(20);
    expect(view.combo).toBe(2);
  });
});

describe("EntityView eruption", () => {
  const eruption = (over: Partial<EnvSnap> = {}): EnvSnap => ({
    id: "eruption",
    phase: 2,
    since: 5,
    ...over,
  });
  const GRID = { width: 9, height: 6 };
  const newGridView = (): EntityView => new EntityView(makeStations(), GRID);
  afterEach(() => vi.restoreAllMocks());

  it("counts an env entry as changed when its embers or its fires differ", () => {
    const env = (e: EnvSnap): Partial<Snapshot> => ({ env: [e] });
    const view = newGridView();
    view.apply(makeKeyframe(10, env(eruption({ embers: [[3, 2, 90]] }))));
    const changed = (tick: number, e: EnvSnap): boolean =>
      view.apply(makeDelta(tick, env(e))).envChanged;
    const before = view.env.get("eruption");
    expect(changed(13, eruption({ embers: [[3, 2, 90]] }))).toBe(false);
    expect(changed(16, eruption({ embers: [[3, 2, 90]], fires: [] }))).toBe(false);
    expect(view.env.get("eruption")).toBe(before);
    expect(changed(19, eruption({ embers: [[3, 2, 91]] }))).toBe(true);
    expect(changed(22, eruption({ fires: [[3, 2, 0]] }))).toBe(true);
    expect(changed(25, eruption({ fires: [[3, 2, 4]] }))).toBe(true);
    expect(changed(28, eruption({ fires: [[3, 2, 4]] }))).toBe(false);
    expect(changed(31, eruption())).toBe(true);
    expect(changed(34, eruption({ phase: 0 }))).toBe(true);
  });

  it("lists the burning tiles row by row, keeps the ones that did not change and drops the rest", () => {
    const view = newGridView();
    const fires = (...list: [number, number, number][]): Partial<Snapshot> => ({
      env: [eruption({ fires: list })],
    });
    view.apply(makeKeyframe(10, fires([3, 2, 0], [1, 4, 10])));
    const { floorFires } = view;
    expect([...floorFires]).toEqual([
      ["3,2", { x: 3, y: 2, progress: 0 }],
      ["1,4", { x: 1, y: 4, progress: 10 }],
    ]);
    const first = floorFires.get("3,2");
    view.apply(makeDelta(13, fires([5, 1, 0], [3, 2, 0], [1, 4, 12])));
    expect([...floorFires.keys()]).toEqual(["5,1", "3,2", "1,4"]);
    expect(floorFires.get("3,2")).toBe(first);
    expect(floorFires.get("1,4")).toEqual({ x: 1, y: 4, progress: 12 });
    view.apply(makeDelta(16)); // no env: nothing changed
    expect(floorFires.size).toBe(3);
    view.apply(makeDelta(19, { env: [eruption()] }));
    expect(floorFires.size).toBe(0);
    view.apply(makeKeyframe(300, fires([3, 2, 0])));
    view.apply(makeKeyframe(600, { env: [] }));
    expect(floorFires.size).toBe(0);
  });

  it("leaves out bad entries with one warning per view", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const bad: unknown[] = [
      5,
      null,
      "3,2",
      { 0: 3 },
      [7],
      [null],
      [[3, 2]],
      [["3", "2", "0"]],
      [[3.5, 2, 0]],
      [[-1, 2, 0]],
      [[9, 2, 0]],
      [[3, 6, 0]],
      [[3, NaN, 0]],
    ];
    const view = newGridView();
    view.apply(makeKeyframe(10));
    bad.forEach((list, i) => {
      const e = { ...eruption(), embers: list, fires: list } as unknown as EnvSnap;
      expect(() => view.apply(makeDelta(13 + 3 * i, { env: [e] }))).not.toThrow();
      expect(view.floorFires.size).toBe(0);
      expect(view.env.get("eruption")).toEqual(eruption());
    });
    expect(warn).toHaveBeenCalledTimes(1);
    const good: [number, number, number] = [3, 2, 7];
    view.apply(makeDelta(100, { env: [eruption({ fires: [[40, 2, 0], good] })] }));
    expect(view.env.get("eruption")).toEqual(eruption({ fires: [good] }));
    expect([...view.floorFires.keys()]).toEqual(["3,2"]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("EntityView keyframe after deltas", () => {
  it("drops everything that is no longer present and keeps what did not change", () => {
    const view = viewAfter(
      makeKeyframe(10, {
        players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(2)],
        items: [makeItemSnap(1, floor(150, 150)), makeItemSnap(2, held(2))],
        orders: [makeOrderSnap(1)],
        env: [{ id: "gangplank", phase: 0, since: 0 }],
      }),
      makeDelta(13, {
        players: [makePlayerSnap(0), makePlayerSnap(1), makePlayerSnap(2)],
        items: [makeItemSnap(3, onStation(1))],
      }),
    );
    const one = view.items.get(1);
    const r = view.apply(
      makeKeyframe(300, {
        players: [makePlayerSnap(0), makePlayerSnap(1)],
        items: [makeItemSnap(1, floor(150, 150)), makeItemSnap(4, onStation(2))],
        orders: [],
        env: [],
      }),
    );
    expect(r.inconsistent).toBeNull();
    expect([...r.itemsRemoved].sort()).toEqual([2, 3]);
    expect(r.itemsAdded).toEqual([4]);
    expect(r.itemsChanged).toEqual([]);
    expect([...view.items.keys()].sort()).toEqual([1, 4]);
    expect(view.items.get(1)).toBe(one);
    expect(view.players.has(2)).toBe(false);
    expect(view.heldBy(2)).toBeNull();
    expect(view.onStation(1)).toBeNull();
    expect(view.orders).toEqual([]);
    expect(view.env.size).toBe(0);
  });
});

describe("makeMatchStart", () => {
  it("builds a starter-kitchen start whose keyframe the view accepts", () => {
    const start = makeMatchStart({ playerCount: 3, stations: makeStations(4) });
    expect(start.levelId).toBe("starter-kitchen");
    expect(start.players.map((p) => [p.slot, p.userId])).toEqual([
      [0, TEST_USER_IDS[0]],
      [1, TEST_USER_IDS[1]],
      [2, TEST_USER_IDS[2]],
    ]);
    expect(Object.keys(start.profile.recipeWeights)).toEqual([...getLevel("starter-kitchen").menu]);
    const view = new EntityView(makeStations(4));
    const r = view.apply(start.keyframe);
    expect(r.inconsistent).toBeNull();
    expect(view.players.size).toBe(3);
    expect(view.timeLeft).toBe(240);
  });
});

describe("testing/snapshots builders", () => {
  it("produce wire data the shared schemas accept", () => {
    const items = [
      makeItemSnap(1, held(0)),
      makeItemSnap(2, onStation(3), { def: "plate" }),
      makeItemSnap(3, inside(2, 0), { state: "chopped", method: "fry", progress: 40, burn: 10 }),
      makeItemSnap(4, floor(350, 450), { def: "dirty-stack", stack: { plates: 2, bowls: 1 } }),
      makeItemSnap(5, flying(410, 275, 800, -400)),
    ];
    const keyframe = makeKeyframe(10, {
      players: [makePlayerSnap(0, { vx: 10, vy: -20, dashT: 2, dashCd: 30 }), makePlayerSnap(1)],
      items,
      stations: [
        makeStationSnap(1),
        makeStationSnap(2, { onFire: true, progress: 50, plates: 2, bowls: 1 }),
      ],
      orders: [makeOrderSnap(1), makeOrderSnap(2, { recipeId: "fried-rice", timeLeft: 12.5 })],
      env: [{ id: "gangplank", phase: 1, since: 5 }],
    });
    const delta = makeDelta(13, { items, removedItems: [7] });
    expect(SnapshotSchema.safeParse(keyframe).error).toBeUndefined();
    expect(SnapshotSchema.safeParse(delta).error).toBeUndefined();
    expect(SnapshotSchema.safeParse(makeKeyframe(0)).error).toBeUndefined();
    expect(SnapshotSchema.safeParse(makeDelta(3)).error).toBeUndefined();
    for (const playerCount of PLAYER_COUNTS) {
      const start = makeMatchStart({ playerCount, stations: makeStations() });
      expect(MatchStartSchema.safeParse(start).error).toBeUndefined();
    }
    expect(MatchStartSchema.safeParse(makeMatchStart({ keyframe })).error).toBeUndefined();
  });
});

// ---------------------------------------------------------------- randomised against a reference model

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Where =
  | { t: "held"; slot: number }
  | { t: "station"; id: number }
  | { t: "in"; item: number }
  | { t: "floor"; x: number; y: number }
  | { t: "fly"; x: number; y: number; dx: number; dy: number };
interface ServerItem {
  id: number;
  def: string;
  state: IngredientState | undefined;
  method: CookingMethod | undefined;
  progress: number;
  burn: number;
  stack: { plates: number; bowls: number } | undefined;
  where: Where;
}

const STATION_COUNT = 12;
const STATES: readonly IngredientState[] = ["raw", "chopped", "cooked", "burnt"];
const METHODS: readonly CookingMethod[] = ["boil", "fry", "grill", "steam"];

/** A tiny authoritative "server": a consistent world, mutated at random, serialised like contracts §4.2. */
class FakeServer {
  tick = 0;
  score = 0;
  combo = 1;
  timeLeft = 240;
  nextId = 1;
  nextOrderId = 1;
  readonly items = new Map<number, ServerItem>();
  readonly contents = new Map<number, number[]>();
  readonly players = new Map<number, PlayerSnap>();
  readonly stations = new Map<number, StationSnap>();
  orders: OrderSnap[] = [];
  readonly env = new Map<string, EnvSnap>();
  private readonly committedItems = new Map<number, string>();
  private readonly committedStations = new Map<number, string>();
  private committedOrders = "";
  private committedEnv = "";
  private removed: number[] = [];

  constructor(private readonly rnd: () => number) {
    this.players.set(0, makePlayerSnap(0));
    this.players.set(1, makePlayerSnap(1));
    for (let id = 1; id <= STATION_COUNT; id++) this.stations.set(id, { id });
    this.env.set("gangplank", { id: "gangplank", phase: 0, since: 0 });
    for (let i = 0; i < 6; i++) this.create();
  }

  private int(n: number): number {
    return Math.floor(this.rnd() * n);
  }
  private pick<T>(list: readonly T[]): T | undefined {
    return list.length === 0 ? undefined : list[this.int(list.length)];
  }

  private randomWhere(forId: number): Where {
    for (;;) {
      const kind = this.int(5);
      if (kind === 0) {
        const busy = new Set(
          [...this.items.values()].flatMap((i) => (i.where.t === "held" ? [i.where.slot] : [])),
        );
        const slot = this.pick([...this.players.keys()].filter((s) => !busy.has(s)));
        if (slot !== undefined) return { t: "held", slot };
      } else if (kind === 1) {
        const busy = new Set(
          [...this.items.values()].flatMap((i) => (i.where.t === "station" ? [i.where.id] : [])),
        );
        const id = this.pick([...this.stations.keys()].filter((s) => !busy.has(s)));
        if (id !== undefined) return { t: "station", id };
      } else if (kind === 2) {
        // A container always has a smaller id than its contents, so containment never forms a cycle.
        const item = this.pick([...this.items.keys()].filter((id) => id < forId));
        if (item !== undefined) return { t: "in", item };
      } else if (kind === 3) {
        return { t: "floor", x: this.int(10) * 100 + 50, y: this.int(8) * 100 + 50 };
      } else {
        return {
          t: "fly",
          x: this.int(1000),
          y: this.int(800),
          dx: this.int(1601) - 800,
          dy: this.int(1601) - 800,
        };
      }
    }
  }

  private place(item: ServerItem, where: Where): void {
    if (item.where.t === "in") {
      const list = this.contents.get(item.where.item) ?? [];
      this.contents.set(
        item.where.item,
        list.filter((id) => id !== item.id),
      );
    }
    item.where = where;
    if (where.t === "in") {
      this.contents.set(where.item, [...(this.contents.get(where.item) ?? []), item.id]);
    }
  }

  create(): void {
    const id = this.nextId++;
    const item: ServerItem = {
      id,
      def: this.pick(["tomato", "plate", "pot", "rice", "dirty-stack"]) ?? "tomato",
      state: undefined,
      method: undefined,
      progress: 0,
      burn: 0,
      stack: undefined,
      where: { t: "floor", x: 50, y: 50 },
    };
    const where = this.randomWhere(id);
    this.items.set(id, item);
    this.place(item, where);
  }

  destroy(id: number): void {
    const item = this.items.get(id);
    if (item === undefined) return;
    for (const child of this.contents.get(id) ?? []) {
      const c = this.items.get(child);
      if (c !== undefined) c.where = { t: "floor", x: 150, y: 150 };
    }
    this.contents.delete(id);
    this.place(item, { t: "floor", x: 0, y: 0 });
    this.items.delete(id);
    this.removed.push(id);
  }

  mutate(): void {
    const op = this.int(13);
    const anyItem = this.pick([...this.items.keys()]);
    const item = anyItem === undefined ? undefined : this.items.get(anyItem);
    switch (op) {
      case 0:
      case 1:
        this.create();
        break;
      case 2:
        if (anyItem !== undefined) this.destroy(anyItem);
        break;
      case 3:
      case 4:
      case 5:
        if (item !== undefined) this.place(item, this.randomWhere(item.id));
        break;
      case 6:
        if (item !== undefined) {
          item.progress = this.int(3) === 0 ? 0 : this.int(101);
          item.burn = this.int(4) === 0 ? this.int(101) : 0;
        }
        break;
      case 7:
        // Sets or clears state, method and the dirty-stack counts.
        if (item !== undefined) {
          item.state = this.int(3) === 0 ? undefined : this.pick(STATES);
          item.method = this.int(2) === 0 ? undefined : this.pick(METHODS);
          item.stack = this.int(2) === 0 ? undefined : { plates: this.int(4), bowls: this.int(4) };
        }
        break;
      case 8: {
        const absent = [0, 1, 2, 3].filter((s) => !this.players.has(s));
        const joining = this.pick(absent);
        if (this.int(2) === 0 && joining !== undefined) {
          this.players.set(joining, makePlayerSnap(joining));
          const bySlot = [...this.players.values()].sort((a, b) => a.slot - b.slot);
          this.players.clear();
          for (const p of bySlot) this.players.set(p.slot, p);
        } else if (this.players.size > 1) {
          const leaving = this.pick([...this.players.keys()]);
          if (leaving !== undefined) {
            this.players.delete(leaving);
            for (const it of this.items.values()) {
              if (it.where.t === "held" && it.where.slot === leaving) {
                this.place(it, { t: "floor", x: 250, y: 250 });
              }
            }
          }
        }
        break;
      }
      case 9: {
        const id = 1 + this.int(STATION_COUNT);
        const s: StationSnap = { id };
        if (this.int(3) === 0) s.onFire = true;
        if (this.int(2) === 0) s.progress = this.int(101);
        if (this.int(3) === 0) s.plates = this.int(4);
        if (this.int(3) === 0) s.bowls = this.int(4);
        this.stations.set(id, s);
        break;
      }
      case 10:
        // Orders are only added or removed: an order never changes in place on the server (its
        // recipe, duration and deadline are fixed), and its timeLeft is only sent when the id list
        // changes (contracts §4.2). Its timeLeft does count down in advance().
        if (this.int(2) === 0 || this.orders.length === 0) {
          const recipeId = this.pick(["banh-mi", "fried-rice"]) ?? "banh-mi";
          const duration = 40 + this.int(40);
          this.orders = [
            ...this.orders,
            makeOrderSnap(this.nextOrderId++, { recipeId, duration, timeLeft: duration }),
          ];
        } else {
          const gone = this.int(this.orders.length);
          this.orders = this.orders.filter((_, i) => i !== gone);
        }
        break;
      case 11:
        this.env.set("gangplank", { id: "gangplank", phase: this.int(2), since: this.tick });
        break;
      default:
        this.score += this.int(30);
        this.combo = 1 + this.int(4);
        break;
    }
  }

  /** Advances the world by `ticks`: players move, flying items move, the clocks run. */
  advance(ticks: number): void {
    this.tick += ticks;
    const seconds = ticks / 60;
    const round1 = (s: number) => Math.max(0, Math.round(s * 10) / 10);
    this.timeLeft = round1(this.timeLeft - seconds);
    this.orders = this.orders.map((o) => ({ ...o, timeLeft: round1(o.timeLeft - seconds) }));
    for (const [slot, p] of this.players) {
      if (this.int(2) === 0) {
        this.players.set(
          slot,
          makePlayerSnap(slot, { x: p.x + this.int(21) - 10, facing: this.int(256) }),
        );
      }
    }
    for (const it of this.items.values()) {
      if (it.where.t === "fly") {
        it.where = { ...it.where, x: it.where.x + Math.round((it.where.dx * ticks) / 60) };
      }
    }
  }

  snapOf(item: ServerItem): ItemSnap {
    const w = item.where;
    const loc: ItemLoc =
      w.t === "in"
        ? { t: "in", item: w.item, index: (this.contents.get(w.item) ?? []).indexOf(item.id) }
        : { ...w };
    const snap: ItemSnap = { id: item.id, def: item.def, loc };
    if (item.state !== undefined) snap.state = item.state;
    if (item.method !== undefined) snap.method = item.method;
    if (item.progress > 0) snap.progress = item.progress;
    if (item.burn > 0) snap.burn = item.burn;
    if (item.stack !== undefined) snap.stack = { ...item.stack };
    return snap;
  }

  /**
   * A keyframe or a delta against the last commit. `commit: false` is a keyframe built outside the
   * broadcast rhythm (a resync): it leaves the commit, and so the next delta, untouched.
   */
  emit(full: boolean, commit = true): Snapshot {
    const items: ItemSnap[] = [];
    for (const item of this.items.values()) {
      const snap = this.snapOf(item);
      if (full || this.committedItems.get(item.id) !== JSON.stringify(snap)) items.push(snap);
    }
    const stations = [...this.stations.values()].filter(
      (s) => full || this.committedStations.get(s.id) !== JSON.stringify(s),
    );
    const orderIds = this.orders.map((o) => o.id).join(",");
    const envText = JSON.stringify([...this.env.values()]);
    const s: Snapshot = {
      tick: this.tick,
      full,
      ack: 0,
      timeLeft: this.timeLeft,
      score: this.score,
      combo: this.combo,
      players: [...this.players.values()].map((p) => ({ ...p })),
    };
    if (full || items.length > 0) s.items = items;
    if (!full && this.removed.length > 0) s.removedItems = [...this.removed];
    if (full || stations.length > 0) s.stations = stations.map((x) => ({ ...x }));
    if (full || orderIds !== this.committedOrders) s.orders = this.orders.map((o) => ({ ...o }));
    if (full || envText !== this.committedEnv)
      s.env = [...this.env.values()].map((e) => ({ ...e }));
    if (commit) {
      this.committedItems.clear();
      for (const item of this.items.values()) {
        this.committedItems.set(item.id, JSON.stringify(this.snapOf(item)));
      }
      this.committedStations.clear();
      for (const st of this.stations.values())
        this.committedStations.set(st.id, JSON.stringify(st));
      this.committedOrders = orderIds;
      this.committedEnv = envText;
      this.removed = [];
    }
    return s;
  }
}

function expectedItemView(snap: ItemSnap): ItemView {
  const l = snap.loc;
  const loc: ItemView["loc"] =
    l.t === "floor"
      ? { t: "floor", x: l.x / 100, y: l.y / 100 }
      : l.t === "fly"
        ? { t: "fly", x: l.x / 100, y: l.y / 100, dx: l.dx / 100, dy: l.dy / 100 }
        : { ...l };
  return {
    id: snap.id,
    def: snap.def,
    state: snap.state ?? null,
    method: snap.method ?? null,
    progress: snap.progress ?? 0,
    burn: snap.burn ?? 0,
    stack: snap.stack ?? null,
    loc,
  };
}

function expectedPlayerView(p: PlayerSnap): PlayerView {
  return {
    slot: p.slot,
    x: p.x / 100,
    y: p.y / 100,
    facing: p.facing,
    flags: p.flags,
    connected: (p.flags & PLAYER_FLAG.connected) !== 0,
  };
}

const STATIONS = makeStations(STATION_COUNT);

function expectedStationView(id: number, s: StationSnap | undefined): StationView {
  const base = STATIONS[id - 1];
  return {
    id,
    type: base?.type ?? "",
    x: base?.x ?? 0,
    y: base?.y ?? 0,
    onFire: s?.onFire ?? false,
    progress: s?.progress ?? 0,
    plates: s?.plates ?? 0,
    bowls: s?.bowls ?? 0,
  };
}

const sorted = (list: Iterable<number>): number[] => [...list].sort((a, b) => a - b);

interface Before {
  first: boolean;
  items: Map<number, ItemView>;
  stations: Map<number, StationView>;
  orders: readonly OrderView[];
}

function capture(view: EntityView): Before {
  return {
    first: !view.hasKeyframe,
    items: new Map(view.items),
    stations: new Map(view.stations),
    orders: view.orders,
  };
}

/** The reported changes are exactly the difference between the view before and after. */
function expectChangesReported(
  view: EntityView,
  r: ApplyResult,
  before: Before,
  s: Snapshot,
): void {
  const added: number[] = [];
  const changed: number[] = [];
  const listed = new Set((s.items ?? []).map((i) => i.id));
  for (const [id, item] of view.items) {
    const old = before.items.get(id);
    if (old === undefined) added.push(id);
    else if (JSON.stringify(old) !== JSON.stringify(item)) changed.push(id);
    else expect(item).toBe(old); // unchanged data keeps its object
    if (old !== undefined && !listed.has(id)) expect(item).toBe(old);
  }
  const removed = [...before.items.keys()].filter((id) => !view.items.has(id));
  expect(sorted(r.itemsAdded)).toEqual(sorted(added));
  expect(sorted(r.itemsChanged)).toEqual(sorted(changed));
  expect(sorted(r.itemsRemoved)).toEqual(sorted(removed));
  const stationsChanged: number[] = [];
  for (const [id, st] of view.stations) {
    const old = before.stations.get(id);
    if (JSON.stringify(old) !== JSON.stringify(st)) stationsChanged.push(id);
    else expect(st).toBe(old);
  }
  expect(sorted(r.stationsChanged)).toEqual(stationsChanged);
  const key = (list: readonly OrderView[]) =>
    list.map((o) => `${o.id}:${o.recipeId}:${o.duration}`).join(",");
  expect(r.ordersChanged).toBe(before.first || key(before.orders) !== key(view.orders));
  if (!r.ordersChanged) expect(view.orders).toBe(before.orders);
}

/** The view equals the server's world. */
function expectEqualToServer(view: EntityView, server: FakeServer): void {
  expect(view.tick).toBe(server.tick);
  const expected = new Map([...server.items.values()].map((i) => [i.id, server.snapOf(i)]));
  expect(sorted(view.items.keys())).toEqual(sorted(expected.keys()));
  for (const [id, snap] of expected) {
    expect(view.items.get(id)).toEqual(expectedItemView(snap));
    expect(view.itemSnaps.get(id)).toEqual(snap);
  }
  for (let slot = 0; slot < 4; slot++) {
    const holder = [...server.items.values()].find(
      (i) => i.where.t === "held" && i.where.slot === slot,
    );
    expect(view.heldBy(slot)?.id ?? null).toBe(holder?.id ?? null);
  }
  for (let id = 1; id <= STATION_COUNT; id++) {
    const on = [...server.items.values()].find((i) => i.where.t === "station" && i.where.id === id);
    expect(view.onStation(id)?.id ?? null).toBe(on?.id ?? null);
  }
  for (const id of server.items.keys()) {
    expect(ids(view.contentsOf(id))).toEqual(server.contents.get(id) ?? []);
  }
  const where = (t: Where["t"]) =>
    sorted([...server.items.values()].filter((i) => i.where.t === t).map((i) => i.id));
  expect(sorted(ids(view.floorItems()))).toEqual(where("floor"));
  expect(sorted(ids(view.flyingItems()))).toEqual(where("fly"));
  expect([...view.players.values()]).toEqual([...server.players.values()].map(expectedPlayerView));
  for (const p of server.players.values()) expect(view.ownSnap(p.slot)).toEqual(p);
  for (const [id, st] of view.stations) {
    expect(st).toEqual(expectedStationView(id, server.stations.get(id)));
  }
  expect(view.orders.map((o) => [o.id, o.recipeId, o.duration])).toEqual(
    server.orders.map((o) => [o.id, o.recipeId, o.duration]),
  );
  expect([...view.env.values()]).toEqual([...server.env.values()]);
  expect([view.timeLeft, view.score, view.combo]).toEqual([
    server.timeLeft,
    server.score,
    server.combo,
  ]);
}

/**
 * The view agrees with itself: every item is where its indexes say, no hand or station holds two
 * items, every container exists and containment has no cycle. A view that reports itself
 * consistent must always pass this, even when it is stale.
 */
function expectSelfConsistent(view: EntityView): void {
  for (const item of view.items.values()) {
    const loc = item.loc;
    if (loc.t === "held") {
      expect(view.players.has(loc.slot)).toBe(true);
      expect(view.heldBy(loc.slot)).toBe(item);
    } else if (loc.t === "station") {
      expect(view.stations.has(loc.id)).toBe(true);
      expect(view.onStation(loc.id)).toBe(item);
    } else if (loc.t === "in") {
      expect(view.items.has(loc.item)).toBe(true);
      expect(view.contentsOf(loc.item)).toContain(item);
      let current: ItemView | undefined = item;
      for (let steps = 0; current?.loc.t === "in"; steps++) {
        expect(steps).toBeLessThanOrEqual(view.items.size);
        current = view.items.get(current.loc.item);
        expect(current).not.toBe(item);
      }
    } else if (loc.t === "floor") {
      expect(view.floorItems()).toContain(item);
    } else {
      expect(view.flyingItems()).toContain(item);
    }
    for (const c of view.contentsOf(item.id)) {
      expect(view.items.get(c.id)).toBe(c);
      expect(c.loc).toMatchObject({ t: "in", item: item.id });
    }
  }
  for (const f of view.floorItems()) expect(view.items.get(f.id)).toBe(f);
  for (const f of view.flyingItems()) expect(view.items.get(f.id)).toBe(f);
}

describe("EntityView against a reference model", () => {
  const coverage = {
    removedItems: 0,
    resyncs: 0,
    resyncsAfterInconsistency: 0,
    drops: 0,
    inconsistent: 0,
    stale: 0,
    stacks: 0,
    keyframeWithoutOrderChange: 0,
  };

  it.each([1, 7, 42, 2024, 9001])(
    "matches the server world over 400 random snapshots (seed %i)",
    (seed) => {
      const rnd = mulberry32(seed);
      const server = new FakeServer(rnd);
      const view = new EntityView(STATIONS);
      const sent: Snapshot[] = [];
      let diverged = false; // a delta was dropped and no keyframe has arrived since
      let wasInconsistent = false;

      const applyChecked = (s: Snapshot): ApplyResult => {
        const before = capture(view);
        const r = view.apply(s);
        expect(r.applied).toBe(true);
        expect(r.newlyInconsistent).toBe(r.inconsistent !== null && !wasInconsistent);
        wasInconsistent = r.inconsistent !== null;
        if (s.full) diverged = false;
        expectChangesReported(view, r, before, s);
        if (!diverged) {
          expect(r.inconsistent).toBeNull();
          expectEqualToServer(view, server);
        } else if (r.inconsistent === null) {
          expectSelfConsistent(view);
        } else {
          coverage.inconsistent++;
        }
        if (s.full && !r.ordersChanged) coverage.keyframeWithoutOrderChange++;
        return r;
      };

      for (let step = 0; step < 400; step++) {
        const mutations = Math.floor(rnd() * 4);
        for (let m = 0; m < mutations; m++) server.mutate();
        server.advance(3);
        const full = step === 0 || step % 25 === 0 || rnd() < 0.02;
        const s = server.emit(full);

        // A delta is lost (corruption): the store must report it or stay self-consistent.
        if (!full && rnd() < 0.05) {
          diverged = true;
          coverage.drops++;
          continue;
        }

        // Now and then a stale copy of an earlier delta turns up first: it must be ignored.
        const stale =
          sent.length > 0 && rnd() < 0.1 ? sent[Math.floor(rnd() * sent.length)] : undefined;
        if (stale !== undefined && !stale.full) {
          const before = capture(view);
          const r = view.apply(stale);
          expect(r).toMatchObject({ applied: false, inconsistent: null, newlyInconsistent: false });
          expect(view.items).toEqual(before.items);
          coverage.stale++;
        }
        sent.push(s);
        if (sent.length > 20) sent.shift();

        if ((s.removedItems?.length ?? 0) > 0) coverage.removedItems++;
        if ((s.items ?? []).some((i) => i.stack !== undefined)) coverage.stacks++;
        const r = applyChecked(s);

        // A resync: when the runtime would ask (newly inconsistent), and at random. The keyframe is
        // built outside the commit rhythm, at this tick or a tick later after more changes, and the
        // next delta is still computed against the last commit.
        if (r.newlyInconsistent || rnd() < 0.04) {
          if (rnd() < 0.5) {
            server.mutate();
            server.advance(1);
          }
          if (r.newlyInconsistent) coverage.resyncsAfterInconsistency++;
          coverage.resyncs++;
          const k = server.emit(true, false);
          expect(applyChecked(k).inconsistent).toBeNull();
        }
      }
    },
    20_000,
  );

  it("covered removals, losses, resyncs, inconsistencies, stale copies, stacks and same-order keyframes", () => {
    for (const [name, count] of Object.entries(coverage)) {
      expect(count, name).toBeGreaterThan(0);
    }
  });
});
