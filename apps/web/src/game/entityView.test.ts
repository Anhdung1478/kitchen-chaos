import { describe, expect, it } from "vitest";
import type {
  EnvSnap,
  ItemLoc,
  ItemSnap,
  OrderSnap,
  PlayerSnap,
  Snapshot,
  StationSnap,
} from "../net/protocol";
import { PLAYER_FLAG } from "../net/protocol";
import { EntityView, type ItemView, type PlayerView, type StationView } from "./entityView";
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

  it("reports an item held by a slot that is not in the match", () => {
    const view = viewAfter(makeKeyframe(10));
    expect(
      view.apply(makeDelta(13, { items: [makeItemSnap(1, held(3))] })).inconsistent,
    ).not.toBeNull();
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
    view.apply(makeDelta(13, { items: [makeItemSnap(1, inside(77, 0))] }));
    const r = view.apply(makeKeyframe(16, { items: [makeItemSnap(1, floor(150, 150))] }));
    expect(r.inconsistent).toBeNull();
    expect(ids(view.floorItems())).toEqual([1]);
  });

  it("reports a player who left while still holding an item", () => {
    const view = viewAfter(makeKeyframe(10, { items: [makeItemSnap(1, held(1))] }));
    expect(view.apply(makeDelta(13, { players: [makePlayerSnap(0)] })).inconsistent).not.toBeNull();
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
    expect(start.profile.recipeWeights).toHaveProperty("banh-mi");
    const view = new EntityView(makeStations(4));
    const r = view.apply(start.keyframe);
    expect(r.inconsistent).toBeNull();
    expect(view.players.size).toBe(3);
    expect(view.timeLeft).toBe(240);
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
  progress: number;
  burn: number;
  where: Where;
}

const STATION_COUNT = 12;

/** A tiny authoritative "server": a consistent world, mutated at random, serialised like contracts §4.2. */
class FakeServer {
  tick = 0;
  score = 0;
  combo = 1;
  timeLeft = 240;
  nextId = 1;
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
    if (where.t === "in")
      this.contents.set(where.item, [...(this.contents.get(where.item) ?? []), item.id]);
  }

  create(): void {
    const id = this.nextId++;
    const item: ServerItem = {
      id,
      def: this.pick(["tomato", "plate", "pot", "rice"]) ?? "tomato",
      progress: 0,
      burn: 0,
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
    const op = this.int(12);
    const anyItem = this.pick([...this.items.keys()]);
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
      case 5: {
        const item = anyItem === undefined ? undefined : this.items.get(anyItem);
        if (item !== undefined) this.place(item, this.randomWhere(item.id));
        break;
      }
      case 6: {
        const item = anyItem === undefined ? undefined : this.items.get(anyItem);
        if (item !== undefined) {
          item.progress = this.int(3) === 0 ? 0 : this.int(101);
          item.burn = this.int(4) === 0 ? this.int(101) : 0;
        }
        break;
      }
      case 7: {
        const absent = [0, 1, 2, 3].filter((s) => !this.players.has(s));
        const joining = this.pick(absent);
        if (this.int(2) === 0 && joining !== undefined) {
          this.players.set(joining, makePlayerSnap(joining));
          const sorted = [...this.players.values()].sort((a, b) => a.slot - b.slot);
          this.players.clear();
          for (const p of sorted) this.players.set(p.slot, p);
        } else if (this.players.size > 1) {
          const leaving = this.pick([...this.players.keys()]);
          if (leaving !== undefined) {
            this.players.delete(leaving);
            for (const item of this.items.values()) {
              if (item.where.t === "held" && item.where.slot === leaving)
                this.place(item, { t: "floor", x: 250, y: 250 });
            }
          }
        }
        break;
      }
      case 8: {
        const id = 1 + this.int(STATION_COUNT);
        const s: StationSnap = { id };
        if (this.int(3) === 0) s.onFire = true;
        if (this.int(2) === 0) s.progress = this.int(101);
        if (this.int(3) === 0) s.plates = this.int(4);
        if (this.int(3) === 0) s.bowls = this.int(4);
        this.stations.set(id, s);
        break;
      }
      case 9:
        if (this.int(2) === 0 || this.orders.length === 0) {
          this.orders = [...this.orders, makeOrderSnap(this.nextId++, { timeLeft: 60 })];
        } else {
          this.orders = this.orders.slice(1);
        }
        break;
      case 10:
        this.env.set("gangplank", { id: "gangplank", phase: this.int(2), since: this.tick });
        break;
      default:
        this.score += this.int(30);
        this.combo = 1 + this.int(4);
        break;
    }
  }

  /** Advances the world by one snapshot period: players move, flying items move. */
  advance(): void {
    this.tick += 3;
    this.timeLeft = Math.max(0, Math.round((this.timeLeft - 0.05) * 10) / 10);
    for (const [slot, p] of this.players) {
      if (this.int(2) === 0)
        this.players.set(
          slot,
          makePlayerSnap(slot, { x: p.x + this.int(21) - 10, facing: this.int(256) }),
        );
    }
    for (const item of this.items.values()) {
      if (item.where.t === "fly")
        item.where = { ...item.where, x: item.where.x + Math.round(item.where.dx / 20) };
    }
  }

  snapOf(item: ServerItem): ItemSnap {
    const w = item.where;
    const loc: ItemLoc =
      w.t === "in"
        ? { t: "in", item: w.item, index: (this.contents.get(w.item) ?? []).indexOf(item.id) }
        : { ...w };
    const snap: ItemSnap = { id: item.id, def: item.def, loc };
    if (item.progress > 0) snap.progress = item.progress;
    if (item.burn > 0) snap.burn = item.burn;
    return snap;
  }

  emit(full: boolean): Snapshot {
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
    // commit
    this.committedItems.clear();
    for (const item of this.items.values())
      this.committedItems.set(item.id, JSON.stringify(this.snapOf(item)));
    this.committedStations.clear();
    for (const st of this.stations.values()) this.committedStations.set(st.id, JSON.stringify(st));
    this.committedOrders = orderIds;
    this.committedEnv = envText;
    this.removed = [];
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

function expectedStationView(base: StationView, s: StationSnap | undefined): StationView {
  return {
    id: base.id,
    type: base.type,
    x: base.x,
    y: base.y,
    onFire: s?.onFire ?? false,
    progress: s?.progress ?? 0,
    plates: s?.plates ?? 0,
    bowls: s?.bowls ?? 0,
  };
}

const sorted = (list: Iterable<number>): number[] => [...list].sort((a, b) => a - b);

describe("EntityView against a reference model", () => {
  it.each([1, 7, 42, 2024])(
    "matches the server world over 400 random snapshots (seed %i)",
    (seed) => {
      const rnd = mulberry32(seed);
      const server = new FakeServer(rnd);
      const view = new EntityView(makeStations(STATION_COUNT));
      const sent: Snapshot[] = [];
      let previous = new Map<number, ItemView>();
      let previousStations = new Map<number, StationView>();

      for (let step = 0; step < 400; step++) {
        const mutations = Math.floor(rnd() * 4);
        for (let m = 0; m < mutations; m++) server.mutate();
        server.advance();
        const full = step === 0 || step % 25 === 0 || rnd() < 0.02;
        const s = server.emit(full);

        // Now and then a stale copy of an earlier snapshot turns up first: it must be ignored.
        const stale =
          sent.length > 0 && rnd() < 0.1 ? sent[Math.floor(rnd() * sent.length)] : undefined;
        if (stale !== undefined && !stale.full) {
          const r = view.apply(stale);
          expect(r.applied).toBe(false);
          expect(r.inconsistent).toBeNull();
        }
        sent.push(s);
        if (sent.length > 20) sent.shift();

        const r = view.apply(s);
        expect(r.applied).toBe(true);
        expect(r.inconsistent).toBeNull();
        expect(view.tick).toBe(server.tick);

        // Items: the table, each view, each raw snap, and what was reported.
        const expected = new Map([...server.items.values()].map((i) => [i.id, server.snapOf(i)]));
        expect(sorted(view.items.keys())).toEqual(sorted(expected.keys()));
        const inDelta = new Set((s.items ?? []).map((i) => i.id));
        const added: number[] = [];
        const changed: number[] = [];
        for (const [id, snap] of expected) {
          const item = view.items.get(id);
          expect(item).toEqual(expectedItemView(snap));
          expect(view.itemSnaps.get(id)).toEqual(snap);
          const before = previous.get(id);
          if (before === undefined) added.push(id);
          else if (JSON.stringify(before) !== JSON.stringify(item)) changed.push(id);
          else expect(item).toBe(before);
          if (!inDelta.has(id)) expect(item).toBe(before);
        }
        expect(sorted(r.itemsAdded)).toEqual(sorted(added));
        expect(sorted(r.itemsChanged)).toEqual(sorted(changed));
        expect(sorted(r.itemsRemoved)).toEqual(
          sorted([...previous.keys()].filter((id) => !expected.has(id))),
        );

        // Indexes.
        for (let slot = 0; slot < 4; slot++) {
          const holder = [...server.items.values()].find(
            (i) => i.where.t === "held" && i.where.slot === slot,
          );
          expect(view.heldBy(slot)?.id ?? null).toBe(holder?.id ?? null);
        }
        for (let id = 1; id <= STATION_COUNT; id++) {
          const on = [...server.items.values()].find(
            (i) => i.where.t === "station" && i.where.id === id,
          );
          expect(view.onStation(id)?.id ?? null).toBe(on?.id ?? null);
        }
        for (const id of server.items.keys()) {
          expect(ids(view.contentsOf(id))).toEqual(server.contents.get(id) ?? []);
        }
        const where = (t: Where["t"]) =>
          sorted([...server.items.values()].filter((i) => i.where.t === t).map((i) => i.id));
        expect(sorted(ids(view.floorItems()))).toEqual(where("floor"));
        expect(sorted(ids(view.flyingItems()))).toEqual(where("fly"));

        // Players, stations, orders, env, HUD.
        expect([...view.players.values()]).toEqual(
          [...server.players.values()].map(expectedPlayerView),
        );
        for (const p of server.players.values()) expect(view.ownSnap(p.slot)).toEqual(p);
        const stationsChanged: number[] = [];
        for (const [id, st] of view.stations) {
          const base = previousStations.get(id) ?? st;
          expect(st).toEqual(expectedStationView(base, server.stations.get(id)));
          if (previousStations.size > 0 && JSON.stringify(base) !== JSON.stringify(st))
            stationsChanged.push(id);
          else if (previousStations.size > 0) expect(st).toBe(base);
        }
        if (previousStations.size > 0) expect(sorted(r.stationsChanged)).toEqual(stationsChanged);
        expect(view.orders.map((o) => o.id)).toEqual(server.orders.map((o) => o.id));
        expect([...view.env.values()]).toEqual([...server.env.values()]);
        expect(view.score).toBe(server.score);
        expect(view.combo).toBe(server.combo);

        previous = new Map(view.items);
        previousStations = new Map(view.stations);
      }
    },
    20_000,
  );
});
