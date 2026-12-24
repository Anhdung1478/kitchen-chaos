import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import {
  buildLevel,
  createRendererKit,
  fxColorFor,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { EntityView } from "../game/entityView";
import type { ChefFrame, RenderFrame } from "../game/runtime";
import { makeDelta, makeItemSnap, makeKeyframe } from "../game/testing/snapshots";
import { PLAYER_FLAG, type ItemSnap } from "../net/protocol";
import { ChefsLayer, COOK_ACTIVITY_SECONDS, type ChefsLayerOptions } from "./ChefsLayer";
import { levelLayoutFrom } from "./levelLayout";

const level = loadLevel(getLevel("starter-kitchen"), 2);
const STOVE = level.stations.find((s) => s.type === "stove")?.id ?? 0;
const players = [
  { userId: "a", slot: 0, chefId: "tomato", displayName: "A" },
  { userId: "b", slot: 1, chefId: "basil", displayName: "B" },
];

function chefFrame(slot: number, over: Partial<ChefFrame> = {}): ChefFrame {
  return {
    slot,
    x: 2.5 + slot,
    y: 2.5,
    facing: 0,
    flags: PLAYER_FLAG.connected,
    connected: true,
    isLocal: slot === 0,
    speed: 0,
    ...over,
  };
}
function frameOf(chefs: ChefFrame[]): RenderFrame {
  return { nowMs: 0, serverTick: 0, renderTick: 0, chefs, flying: new Map() };
}

let kit: RendererKit;
let levelView: LevelView;
let parent: Group;
let view: EntityView;
let burst: Mock<ChefsLayerOptions["burst"]>;
let layer: ChefsLayer;

function apply(items: ItemSnap[], full = false): void {
  view.apply(full ? makeKeyframe(view.tick + 1, { items }) : makeDelta(view.tick + 1, { items }));
}

describe("ChefsLayer", () => {
  beforeEach(() => {
    kit = createRendererKit();
    levelView = buildLevel(kit, levelLayoutFrom(level));
    parent = new Group();
    view = new EntityView(level.stations.map((s) => ({ id: s.id, type: s.type, x: s.x, y: s.y })));
    apply([], true);
    burst = vi.fn<ChefsLayerOptions["burst"]>();
    layer = new ChefsLayer({ parent, kit, players, level, levelView, burst });
  });
  afterEach(() => {
    layer.dispose();
    levelView.dispose();
    kit.dispose();
  });

  it("makes one rig per player, hidden until a frame lists it, and removes them on dispose", () => {
    const a = layer.rig(0);
    const b = layer.rig(1);
    expect(a?.chefId).toBe("tomato");
    expect(b?.chefId).toBe("basil");
    expect(layer.rig(2)).toBeNull();
    expect(a?.root.parent).toBe(parent);
    expect(a?.root.visible).toBe(false);
    layer.update(frameOf([chefFrame(0)]), 0.016, view);
    expect(a?.root.visible).toBe(true);
    expect(b?.root.visible).toBe(false);
    expect(a?.root.position.toArray()).toEqual([2.5, 0, 2.5]);
    layer.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it("plays the gesture of each hand event for its slot", () => {
    const play = vi.spyOn(layer.rig(1) ?? fail(), "play");
    layer.onEvents(
      [
        { e: "pickup", slot: 1, itemId: 1 },
        { e: "throw", slot: 1, itemId: 1 },
        { e: "catch", slot: 1, itemId: 1 },
        { e: "place", slot: 1, itemId: 1 },
        { e: "orderServed", id: 1, slot: 1, base: 1, tip: 0, combo: 1, total: 1 },
        { e: "pickup", slot: 0, itemId: 2 },
      ],
      view,
    );
    expect(play.mock.calls.map((c) => c[0])).toEqual([
      "pickUp",
      "throw",
      "catch",
      "putDown",
      "serve",
    ]);
  });

  it("cooks for 1 s after a place into cookware, also when the snapshot comes after the event", () => {
    apply([
      makeItemSnap(1, { t: "station", id: STOVE }, { def: "pot" }),
      makeItemSnap(2, { t: "held", slot: 0 }, { def: "rice" }),
    ]);
    layer.onEvents([{ e: "place", slot: 0, itemId: 2 }], view);
    layer.update(frameOf([chefFrame(0)]), 0.016, view);
    expect(layer.rig(0)?.activity).toBe("none");
    apply([makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "rice" })]);
    layer.onApplied(view);
    layer.update(frameOf([chefFrame(0)]), 0.016, view);
    expect(layer.rig(0)?.activity).toBe("cook");
    layer.update(frameOf([chefFrame(0)]), COOK_ACTIVITY_SECONDS, view);
    layer.update(frameOf([chefFrame(0)]), 0.016, view);
    expect(layer.rig(0)?.activity).toBe("none");
  });

  it("chops, washes and sprays from the flags", () => {
    layer.update(
      frameOf([chefFrame(0, { flags: PLAYER_FLAG.chopping | PLAYER_FLAG.connected })]),
      0.016,
      view,
    );
    expect(layer.rig(0)?.activity).toBe("chop");
    layer.update(
      frameOf([chefFrame(0, { flags: PLAYER_FLAG.washing | PLAYER_FLAG.connected })]),
      0.016,
      view,
    );
    expect(layer.rig(0)?.activity).toBe("wash");
    layer.update(
      frameOf([chefFrame(0, { flags: PLAYER_FLAG.spraying | PLAYER_FLAG.connected })]),
      0.016,
      view,
    );
    expect(layer.rig(0)?.activity).toBe("spray");
  });

  it("throws chop flecks in the ingredient's colour at the board the chopping chef faces", () => {
    const board = level.stations.find((s) => s.type === "board");
    if (board === undefined) fail();
    apply([makeItemSnap(1, { t: "station", id: board.id }, { def: "pork" })]);
    const chopping = chefFrame(0, {
      x: board.x + 1.5,
      y: board.y + 0.5,
      facing: Math.PI,
      flags: PLAYER_FLAG.chopping | PLAYER_FLAG.connected,
    });
    for (let i = 0; i < 120; i++) layer.update(frameOf([chopping]), 0.016, view);
    const flecks = burst.mock.calls.filter((c) => c[0] === "chopFlecks");
    expect(flecks.length).toBeGreaterThan(0);
    expect(flecks[0]?.[1]).toEqual(levelView.itemAnchor(board.id));
    expect(flecks[0]?.[2]).toEqual({ color: fxColorFor("pork") });
  });

  it("puffs once at the feet when a dash starts", () => {
    const dashing = chefFrame(0, { flags: PLAYER_FLAG.dashing | PLAYER_FLAG.connected, x: 4.5 });
    layer.update(frameOf([chefFrame(0)]), 0.016, view);
    layer.update(frameOf([dashing]), 0.016, view);
    layer.update(frameOf([dashing]), 0.016, view);
    const puffs = burst.mock.calls.filter((c) => c[0] === "dashPuff");
    expect(puffs).toHaveLength(1);
    expect(puffs[0]?.[1]).toMatchObject({ x: 4.5, y: 0, z: 2.5 });
  });

  it.each([0, 1])(
    "does not draw chef %i while it is knocked out, and draws it again after",
    (slot) => {
      const stop = vi.fn();
      const loop = vi.fn<NonNullable<ChefsLayerOptions["loop"]>>(() => ({
        kind: "extinguisherSpray" as const,
        active: true,
        setPosition: vi.fn(),
        setDirection: vi.fn(),
        setIntensity: vi.fn(),
        stop,
      }));
      const { connected, spraying, dashing, out } = PLAYER_FLAG;
      const mine = new ChefsLayer({ parent, kit, players, level, levelView, burst, loop });
      const root = mine.rig(slot)?.root;
      const drawn = (): { ring: boolean; casters: number } => {
        const found = { ring: false, casters: 0 };
        root?.traverseVisible((o) => {
          if (o.name === "chef-ring") found.ring = true;
          if (o.castShadow) found.casters += 1;
        });
        return found;
      };
      mine.update(frameOf([chefFrame(slot, { flags: connected | spraying })]), 0.016, view);
      expect(drawn().ring).toBe(true);
      expect(drawn().casters).toBeGreaterThan(5);
      mine.update(frameOf([chefFrame(slot, { flags: connected | out })]), 0.016, view);
      // Its ring goes with it and nothing of it casts a shadow; what it was doing ends.
      expect(drawn()).toEqual({ ring: false, casters: 0 });
      expect(root?.visible).toBe(false);
      expect(stop).toHaveBeenCalledTimes(1);
      burst.mockClear();
      mine.update(frameOf([chefFrame(slot, { flags: connected | out | dashing })]), 0.016, view);
      expect(burst).not.toHaveBeenCalled();
      mine.update(frameOf([chefFrame(slot)]), 0.016, view);
      expect(root?.visible).toBe(true);
      mine.dispose();
    },
  );

  it("starts, aims along the chef's facing, and stops the extinguisherSpray loop when spraying toggles", () => {
    const stop = vi.fn();
    const setPosition = vi.fn();
    const setDirection = vi.fn();
    const loop = vi.fn<NonNullable<ChefsLayerOptions["loop"]>>(() => ({
      kind: "extinguisherSpray" as const,
      active: true,
      setPosition,
      setDirection,
      setIntensity: vi.fn(),
      stop,
    }));
    const sprayLayer = new ChefsLayer({ parent, kit, players, level, levelView, burst, loop });
    const east = chefFrame(0, { facing: 0, flags: PLAYER_FLAG.spraying | PLAYER_FLAG.connected });
    const south = chefFrame(0, {
      facing: Math.PI / 2,
      flags: PLAYER_FLAG.spraying | PLAYER_FLAG.connected,
    });
    sprayLayer.update(frameOf([east]), 0.016, view);
    expect(loop).toHaveBeenCalledTimes(1);
    expect(loop.mock.calls[0]?.[0]).toBe("extinguisherSpray");
    expect(loop.mock.calls[0]?.[2]?.direction).toMatchObject({ x: 1, z: 0 });
    // From the extinguisher in the hands of the chef as drawn, larger than the model.
    const nozzle = loop.mock.calls[0]?.[1] as { x: number; y: number; z: number };
    expect(nozzle.x).toBeCloseTo(east.x + 0.5 * 1.18, 12);
    expect(nozzle.y).toBeCloseTo(0.72 * 1.18, 12);
    sprayLayer.update(frameOf([south]), 0.016, view);
    expect(loop).toHaveBeenCalledTimes(1);
    expect(setDirection).toHaveBeenCalledWith(expect.objectContaining({ z: 1 }));
    expect(setPosition).toHaveBeenCalledTimes(1);
    // The same scratch objects every frame: nothing is allocated while spraying.
    sprayLayer.update(frameOf([east]), 0.016, view);
    expect(setPosition.mock.calls[1]?.[0]).toBe(setPosition.mock.calls[0]?.[0]);
    expect(setDirection.mock.calls[1]?.[0]).toBe(setDirection.mock.calls[0]?.[0]);
    sprayLayer.update(frameOf([chefFrame(0)]), 0.016, view);
    expect(stop).toHaveBeenCalledTimes(1);
    sprayLayer.dispose();
  });
});

function fail(): never {
  throw new Error("missing rig");
}
