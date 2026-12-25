// Thrown items as they are drawn, on the real simulation (testing/throwScene.ts).
import { getPlayer } from "@kc/game-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameEvent, InputMsg } from "../net/protocol";
import { audioEngine } from "./audioBridge";
import type { ItemView } from "./entityView";
import { ThrowScene } from "./testing/throwScene";

type Presses = { [slot: number]: Partial<InputMsg> };

/** Tiles per tick of a throw (8 tiles/s). */
const STEP = 8 / 60;

interface Drawn {
  tick: number;
  /** Where the item is drawn in flight; null when it is drawn at its place in the view. */
  at: { x: number; y: number; fall: number; hop: number } | null;
  view: ItemView | undefined;
  /** The events that reached the scene in this tick. */
  seen: GameEvent["e"][];
}

let scene: ThrowScene | null = null;

beforeEach(() => {
  vi.spyOn(audioEngine, "playEvent").mockImplementation(() => undefined);
  vi.spyOn(audioEngine, "startMusic").mockImplementation(() => undefined);
});
afterEach(() => {
  scene?.dispose();
  scene = null;
});

function open(opts?: ConstructorParameters<typeof ThrowScene>[0]): ThrowScene {
  scene = new ThrowScene(opts);
  return scene;
}

/** `ticks` ticks from the throw by slot 0 on; `then` may press keys at each. */
function throwIt(
  s: ThrowScene,
  id: number,
  ticks = 70,
  then: (tick: number) => Presses = () => ({}),
): Drawn[] {
  let seen: GameEvent["e"][] = [];
  const off = s.runtime.subscribe({ onEvents: (e) => seen.push(...e.map((x) => x.e)) });
  const out: Drawn[] = [];
  for (let i = 0; i < ticks; i++) {
    seen = [];
    const frame = s.tick(i === 0 ? { 0: { throw: true } } : then(i));
    const p = frame.flying.get(id);
    out.push({
      tick: s.state.tick,
      at: p === undefined ? null : { x: p.x, y: p.y, fall: p.fall, hop: p.hop },
      view: s.runtime.view.items.get(id),
      seen,
    });
  }
  off();
  return out;
}

function flight(drawn: Drawn[]): { first: number; last: number; path: { x: number; y: number }[] } {
  const first = drawn.findIndex((d) => d.at !== null);
  const last = drawn.findLastIndex((d) => d.at !== null);
  const path = drawn.slice(first, last + 1).map((d) => {
    if (d.at === null) throw new Error(`not drawn in flight in tick ${d.tick}`);
    return d.at;
  });
  return { first, last, path };
}

/** The lengths of the drawn steps between two frames. */
function steps(path: { x: number; y: number }[]): number[] {
  return path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
}

const tickOf = (drawn: Drawn[], e: GameEvent["e"]) => drawn.findIndex((d) => d.seen.includes(e));

describe("a thrown item is drawn to the end of its flight", () => {
  it("onto a counter: no hang at the start, no jump at the end, and the landing is heard when seen", () => {
    const s = open();
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 8.5, y: 2.5, facing: 0 });
    const drawn = throwIt(s, id);
    const { first, last, path } = flight(drawn);
    expect(s.runtime.view.items.get(id)?.loc.t).toBe("station");

    // It leaves the hands about 0.1 s after the throw, moving from its first frame on.
    expect(first).toBeLessThanOrEqual(9);
    const moved = steps(path);
    expect(Math.min(...moved)).toBeGreaterThan(STEP * 0.8);
    expect(Math.max(...moved)).toBeLessThan(STEP * 1.2);
    expect(drawn.every((d) => (d.at?.hop ?? 0) === 0)).toBe(true);
    // Its last frame in the air is at most a step from the middle of the counter tile.
    expect(Math.hypot(path.at(-1)!.x - 12.5, path.at(-1)!.y - 2.5)).toBeLessThan(STEP * 1.2);

    // The view knows of the landing earlier; the event comes in the frame that shows it.
    expect(drawn.findIndex((d) => d.view?.loc.t === "station")).toBeLessThan(last);
    expect(tickOf(drawn, "throw")).toBe(0);
    expect(tickOf(drawn, "place")).toBe(last + 1);
    expect(audioEngine.playEvent).toHaveBeenLastCalledWith(
      { e: "place", slot: 0, itemId: id },
      { localSlot: 0 },
    );
  });

  it("into another chef's hands", () => {
    const s = open();
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 4.5, y: 2.5, facing: 0 });
    s.stand(1, { x: 8.5, y: 2.5, facing: 128 });
    const drawn: Drawn[] = [];
    const carrying: string[] = [];
    drawn.push(
      ...throwIt(s, id, 70, () => {
        carrying.push(`${s.runtime.carrying(0)}/${s.runtime.carrying(1)}`);
        return {};
      }),
    );
    const { first, last, path } = flight(drawn);
    expect(s.runtime.view.heldBy(1)?.id).toBe(id);
    expect(Math.max(...steps(path))).toBeLessThan(STEP * 1.2);
    expect(Math.min(...steps(path))).toBeGreaterThan(STEP * 0.8);
    expect(Math.hypot(path.at(-1)!.x - 8, path.at(-1)!.y - 2.5)).toBeLessThan(STEP * 1.2);
    expect(tickOf(drawn, "catch")).toBe(last + 1);
    // carrying[i] is read before tick i + 1: the thrower until it leaves, the catcher once it is there.
    expect(new Set(carrying.slice(0, first))).toEqual(new Set(["true/false"]));
    expect(new Set(carrying.slice(first, last + 1))).toEqual(new Set(["false/false"]));
    expect(new Set(carrying.slice(last + 1))).toEqual(new Set(["false/true"]));
  });

  it("into my own hands", () => {
    const s = open({ mine: 1 });
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 4.5, y: 2.5, facing: 0 });
    s.stand(1, { x: 9.5, y: 2.5, facing: 128 });
    const drawn = throwIt(s, id);
    const { last, path } = flight(drawn);
    expect(s.runtime.view.heldBy(1)?.id).toBe(id);
    expect(Math.max(...steps(path))).toBeLessThan(0.3);
    expect(tickOf(drawn, "catch")).toBe(last + 1);
    expect(s.runtime.carrying(1)).toBe(true);
  });

  it("nothing takes it: it hops on to the nearest free counter, and is heard when it is there", () => {
    const s = open();
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 3.7, y: 2.5, facing: 0 });
    s.stand(1, { x: 10.5, y: 6.5, facing: 0 });
    const drawn = throwIt(s, id, 90);
    const { last, path } = flight(drawn);
    const loc = s.runtime.view.items.get(id)?.loc;
    const at = loc?.t === "station" ? s.runtime.view.stations.get(loc.id) : undefined;
    if (at === undefined) throw new Error(`landed ${loc?.t}`);
    expect(at.type).toBe("counter");
    // It is on the way for a while, in steps an eye can follow, and ends on the counter.
    const hops = drawn.flatMap((d) => (d.at === null ? [] : [d.at.hop]));
    const up = hops.findIndex((h) => h > 0);
    expect(hops.length - up).toBeGreaterThanOrEqual(12);
    expect(hops.length - up).toBeLessThanOrEqual(31);
    expect(Math.max(...steps(path))).toBeLessThan(0.4);
    expect(Math.hypot(path.at(-1)!.x - at.x - 0.5, path.at(-1)!.y - at.y - 0.5)).toBeLessThan(0.4);
    // One arc: up, then down.
    const top = hops.indexOf(Math.max(...hops));
    expect(hops[top]).toBeGreaterThan(0.3);
    expect(hops.slice(up, top + 1)).toEqual([...hops.slice(up, top + 1)].sort((a, b) => a - b));
    expect(hops.slice(top)).toEqual([...hops.slice(top)].sort((a, b) => b - a));
    expect(hops.at(-1)).toBeLessThan(0.25);
    expect(drawn.every((d) => (d.at?.fall ?? 0) === 0)).toBe(true);
    expect(tickOf(drawn, "place")).toBe(last + 1);
  });

  it("over water just short of a counter: it goes straight on to it", () => {
    const s = open({ levelId: "floating-restaurant" });
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 6.13, y: 2.35, facing: 48 });
    const drawn = throwIt(s, id, 90);
    const { last, path } = flight(drawn);
    expect(s.runtime.view.items.get(id)?.loc.t).toBe("station");
    expect(drawn.every((d) => (d.at?.hop ?? 0) === 0)).toBe(true);
    expect(Math.max(...steps(path))).toBeLessThan(STEP * 1.2);
    expect(tickOf(drawn, "place")).toBe(last + 1);
  });

  describe("with the thrower turning away right after the throw", () => {
    /** Slot 0 touches a counter, the trash or slot 1, to its left; the trash takes nothing. */
    function touching(s: ThrowScene, what: "counter" | "chef" | "trash"): number {
      const id = s.takeFromCrate(0);
      const at = s.state.level.stations.find((x) => x.type === what && x.x === 1 && x.y > 1);
      if (what === "chef") s.stand(1, { x: 4.8, y: 2.5, facing: 0 });
      s.stand(0, { x: 5.5, y: 2.5, facing: 128 });
      if (at !== undefined) s.stand(0, { x: at.x + 1.36, y: at.y + 0.5, facing: 128 });
      return id;
    }
    const phases = [0, 1, 2];

    it.each(
      (["counter", "chef"] as const).flatMap((what) =>
        phases.flatMap((phase) =>
          ([0, 1] as const).flatMap((mine) =>
            [1, 2, 4, 7].map((after) => ({ what, phase, mine, after })),
          ),
        ),
      ),
    )(
      "the $what that took it is flown to, $phase ticks after a snapshot, turned after $after, seen by slot $mine",
      ({ what, phase, mine, after }) => {
        const s = open({ mine });
        const id = touching(s, what);
        for (let i = 0; i < 12 || s.state.tick % 3 !== phase; i++) s.tick();
        const from = s.body(0).x;
        const drawn = throwIt(s, id, 60, (i) => {
          if (i === after) s.body(0).facing = 0;
          return {};
        });
        const { first, last, path } = flight(drawn);
        expect(s.runtime.view.items.get(id)?.loc.t).toBe(what === "chef" ? "held" : "station");
        expect(drawn.every((d) => (d.at?.hop ?? 0) === 0)).toBe(true);
        expect(path[0]!.x).toBeLessThan(from);
        expect(last - first).toBeLessThan(12);
      },
    );

    it("a throw right after a turn is flown to the counter as well, for who watches", () => {
      for (const phase of phases) {
        const s = open({ mine: 1 });
        const id = touching(s, "counter");
        s.body(0).facing = 0;
        for (let i = 0; i < 12 || s.state.tick % 3 !== phase; i++) s.tick();
        s.body(0).facing = 128;
        const drawn = throwIt(s, id, 60);
        expect(s.runtime.view.items.get(id)?.loc.t).toBe("station");
        expect(drawn.every((d) => (d.at?.hop ?? 0) === 0)).toBe(true);
        s.dispose();
      }
    });

    const press = (type: "keydown" | "keyup", code: string) =>
      window.dispatchEvent(new KeyboardEvent(type, { code }));

    it.each(
      (["counter", "trash"] as const).flatMap((what) =>
        phases.flatMap((phase) => [0, 3, 9].map((lag) => ({ what, phase, lag }))),
      ),
    )(
      "with keys, $lag ticks from the server, $phase after a snapshot: it leaves towards the $what",
      ({ what, phase, lag }) => {
        const s = open({ lag });
        const id = touching(s, what);
        for (let i = 0; i < 40 || s.state.tick % 3 !== phase; i++) s.tick();
        const from = s.body(0).x;
        press("keydown", "KeyQ");
        const out: { x: number; hop: number }[] = [];
        for (let i = 0; i < 90; i++) {
          if (i === 1) {
            press("keyup", "KeyQ");
            press("keydown", "ArrowRight");
          }
          if (i === 12) press("keyup", "ArrowRight");
          const p = s.tick().flying.get(id);
          if (p !== undefined) out.push({ x: p.x, hop: p.hop });
        }
        expect(s.runtime.view.items.get(id)?.loc.t).toBe("station");
        expect(s.body(0).x).toBeGreaterThan(from + 0.3); // it did turn and go
        expect(out[0]!.x).toBeLessThan(from);
        expect(Math.max(...out.map((p) => p.hop)) > 0).toBe(what === "trash");
      },
    );
  });

  it("picked up in the middle of the hop: it comes down into the hands of who took it", () => {
    const s = open();
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 3.7, y: 2.5, facing: 0 });
    s.stand(1, { x: 10.5, y: 6.5, facing: 0 });
    let pressed = false;
    const drawn = throwIt(s, id, 90, (): Presses => {
      const loc = s.state.items.get(id)?.loc;
      if (pressed || loc?.kind !== "onStation") return {};
      const at = s.state.level.stations[loc.stationId - 1]!;
      const below = s.state.level.stationIdAt[(at.y + 1) * s.state.level.width + at.x] === 0;
      s.stand(1, { x: at.x + 0.5, y: at.y + (below ? 1.4 : -0.4), facing: below ? 192 : 64 });
      pressed = true;
      return { 1: { interact: true } };
    });
    const { path } = flight(drawn);
    expect(s.runtime.view.heldBy(1)?.id).toBe(id);
    expect(Math.max(...steps(path))).toBeLessThan(0.6);
    const hops = drawn.flatMap((d) => (d.at === null ? [] : [d.at.hop]));
    for (let i = 1; i < hops.length; i++)
      expect(Math.abs(hops[i]! - hops[i - 1]!)).toBeLessThan(0.2);
    const order = drawn.flatMap((d) => d.seen).filter((e) => e === "place" || e === "pickup");
    expect(order).toEqual(["place", "pickup"]);
  });

  it("with no free counter it is lost: drawn falling after the view has forgotten it", () => {
    const s = open({ levelId: "floating-restaurant" });
    for (const st of s.state.level.stations) {
      if (st.type === "counter") st.fire = { spreadTicks: 0, sprayTicks: 0 }; // none is free
    }
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 6.4, y: 2.36, facing: 46 });
    const drawn = throwIt(s, id);
    const { last, path } = flight(drawn);
    const gone = drawn.findIndex((d) => d.view === undefined);
    expect(gone).toBeGreaterThan(0);
    expect(last - gone).toBeGreaterThanOrEqual(5);
    expect(Math.max(...steps(path))).toBeLessThan(STEP * 1.2);
    expect(Math.hypot(path.at(-1)!.x - 8.54, path.at(-1)!.y - 6.88)).toBeLessThan(0.5);
    expect(drawn[last]!.at!.fall).toBeGreaterThan(0.7);
  });

  describe("from right beside a trash can, over before a snapshot shows it", () => {
    /** Slot 0 touches the trash can, and the next tick is the one after a snapshot. */
    function atTheTrash(s: ThrowScene): void {
      const trash = s.state.level.stations.find((x) => x.type === "trash")!;
      const side = s.state.level.stationIdAt[trash.y * s.state.level.width + trash.x + 1] === 0;
      s.stand(0, {
        x: trash.x + 0.5 + (side ? 0.86 : -0.86),
        y: trash.y + 0.5,
        facing: side ? 128 : 0,
      });
      do s.tick();
      while (s.state.tick % 3 !== 0);
    }

    it("is heard to land when it is seen to, after a hop", () => {
      const s = open();
      const id = s.takeFromCrate(0);
      atTheTrash(s);
      const drawn = throwIt(s, id);
      expect(drawn.some((d) => d.view?.loc.t === "fly")).toBe(false); // the case this test is about
      const { last } = flight(drawn);
      expect(Math.max(...drawn.map((d) => d.at?.hop ?? 0))).toBeGreaterThan(0.3);
      expect(tickOf(drawn, "throw")).toBe(0);
      expect(tickOf(drawn, "place")).toBe(last + 1);
      expect(drawn.flatMap((d) => d.seen).filter((e) => e === "place")).toHaveLength(1);
      expect(s.runtime.inFlight(id)).toBe(false);
    });

    it("with no free counter it falls from the hands", () => {
      const s = open();
      for (const st of s.state.level.stations) {
        if (st.type === "counter") st.fire = { spreadTicks: 0, sprayTicks: 0 };
      }
      const id = s.takeFromCrate(0);
      atTheTrash(s);
      const drawn = throwIt(s, id);
      expect(s.runtime.view.items.has(id)).toBe(false);
      expect(Math.max(...drawn.map((d) => d.at?.fall ?? 0))).toBeGreaterThan(0.7);
    });
  });

  it("picked up again at once: it goes on to the chef who took it, and the sounds keep their order", () => {
    const s = open();
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 8.5, y: 2.5, facing: 0 });
    // At the counter with the back to the flight, so there is no catch.
    s.stand(1, { x: 11.5, y: 2.5, facing: 0 });
    let pressed = false;
    const drawn = throwIt(s, id, 70, (): Presses => {
      if (pressed || s.state.items.get(id)?.loc.kind !== "onStation") return {};
      pressed = true;
      return { 1: { interact: true } };
    });
    const { last, path } = flight(drawn);
    expect(s.runtime.view.heldBy(1)?.id).toBe(id);
    expect(Math.max(...steps(path))).toBeLessThan(0.3);
    const place = tickOf(drawn, "place");
    expect(place).toBe(last + 1);
    expect(drawn[place]!.seen).toEqual(["place", "pickup"]);
  });

  it("caught and thrown on at once: one continuous way, and nothing waits for ever", () => {
    const s = open();
    const id = s.takeFromCrate(0);
    s.stand(0, { x: 4.5, y: 2.5, facing: 0 });
    s.stand(1, { x: 8.5, y: 2.5, facing: 128 });
    let thrown = false;
    const drawn = throwIt(s, id, 90, (): Presses => {
      const loc = s.state.items.get(id)?.loc;
      if (thrown || loc?.kind !== "held") return {};
      thrown = true;
      s.stand(1, { x: 8.5, y: 2.5, facing: 64 });
      return { 1: { throw: true } };
    });
    const { path } = flight(drawn);
    expect(Math.max(...steps(path))).toBeLessThan(0.45);
    expect(drawn.at(-1)!.at).toBeNull();
    const seen = drawn.flatMap((d) => d.seen).filter((e) => e !== "orderNew");
    expect(seen.slice(0, 3)).toEqual(["throw", "catch", "throw"]);
  });
});

describe("a hidden tab, where no frame is drawn", () => {
  /** Slot 0 takes a new item and throws it onto the counter; `ticks` ticks from the throw on. */
  function throwHidden(s: ThrowScene, ticks: number): number {
    const crate = s.state.level.stations.find((x) => x.type === "crate" && x.y === 1)!;
    s.stand(0, { x: crate.x + 0.5, y: crate.y + 1.4, facing: 192 });
    s.tickHidden({ 0: { interact: true } });
    const held = getPlayer(s.state, 0)?.heldItemId ?? -1;
    for (let i = 0; i < 5; i++) s.tickHidden();
    s.stand(0, { x: 8.5, y: 2.5, facing: 0 });
    s.tickHidden({ 0: { throw: true } });
    for (let i = 1; i < ticks; i++) s.tickHidden();
    return held;
  }

  it("on the return only the last second is heard and seen, and every item is where it belongs", () => {
    const s = open();
    s.tick();
    const old = [throwHidden(s, 100), throwHidden(s, 100)];
    const recent = throwHidden(s, 45);
    const seen: GameEvent[] = [];
    s.runtime.subscribe({ onEvents: (e) => seen.push(...e) });
    vi.mocked(audioEngine.playEvent).mockClear();
    const landed = s.events.filter(({ event: e }) => e.e === "place" && "itemId" in e);
    expect(landed.length).toBeGreaterThanOrEqual(1);

    for (let i = 0; i < 20; i++) s.tick();
    const about = (id: number) => seen.filter((e) => "itemId" in e && e.itemId === id);
    for (const id of old) expect(about(id)).toEqual([]);
    const lastSecond = s.events.filter(
      ({ event: e }) => (e.e === "place" || e.e === "catch") && e.itemId === recent,
    );
    expect(about(recent)).toEqual(lastSecond.map((x) => x.event));
    expect(vi.mocked(audioEngine.playEvent)).toHaveBeenCalledTimes(seen.length);
    for (const id of [...old, recent]) expect(s.runtime.inFlight(id)).toBe(false);
  });

  it("an old landing is not heard when the item is thrown again before the return", () => {
    const s = open();
    s.tick();
    const id = throwHidden(s, 100);
    expect(s.state.items.get(id)?.loc.kind).toBe("onStation");
    const seen: GameEvent[] = [];
    s.runtime.subscribe({ onEvents: (e) => seen.push(...e) });
    s.stand(0, { x: 11.5, y: 2.5, facing: 0 });
    s.tickHidden({ 0: { interact: true } });
    expect(getPlayer(s.state, 0)?.heldItemId).toBe(id);
    s.stand(0, { x: 8.5, y: 3.5, facing: 128 });
    s.tickHidden({ 0: { throw: true } });
    for (let i = 0; i < 6; i++) s.tickHidden();
    expect(seen.map((e) => e.e)).toEqual(["pickup", "throw"]);
  });
});
