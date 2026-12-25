import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Prompt } from "@kc/game-core";
import { act, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { OrthographicCamera, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import type { MatchRuntime } from "../../game/runtime";
import { LEVEL_QUIET_VOLCANO } from "../../game/testing/levels";
import {
  makeDelta,
  makeItemSnap,
  makeOrderSnap,
  makePlayerSnap,
} from "../../game/testing/snapshots";
import { useLanguage } from "../../i18n/language";
import { anchors } from "../../scene/anchors";
import { clearFrame, publishFrame } from "../../scene/frameBus";
import { createBlockoutLookup } from "../../scene/blockoutLookup";
import { registerSceneLookup } from "../../scene/sceneLookup";
import {
  FACING_UP,
  runtimeAt,
  stationIdAt,
  type RuntimeAtOptions,
} from "../../scene/testing/runtimeAt";
import { PLAYER_FLAG } from "../../net/protocol";
import { useMatchHud } from "../../state/matchHud";
import { DEFAULT_SETTINGS, useSettings } from "../../state/settings";
import { useTargetStore } from "../../state/target";
import {
  BUBBLE_MS,
  BUBBLE_PLACE,
  DONE_RING_MS,
  TAG_AGAIN_MS,
  FIRE_RING_LIFT,
  HAND_IN_LIFT,
  HELD_RING_FORWARD,
  HELD_RING_LIFT,
  listObstacles,
  NAME_LIFT,
  TAGS_WHOLE_MS,
  WorldLabels,
} from "./WorldLabels";
import { MATCH_CHEF_SCALE } from "../../scene/chefObject";

const takePork: Prompt = {
  target: { kind: "station", stationId: 4 },
  interact: { kind: "takeFromCrate" },
  prep: null,
  subject: "pork",
};

let disposers: (() => void)[] = [];

function mount(opts: Partial<RuntimeAtOptions> = {}): MatchRuntime {
  const made = runtimeAt({ x: 3.5, y: 2.5, facing: FACING_UP, ...opts });
  const lookup = createBlockoutLookup(made.runtime.level);
  const unregister = registerSceneLookup(lookup, 0);
  disposers.push(made.dispose, unregister, lookup.dispose);
  act(() => useRuntimeHolder.setState({ runtime: made.runtime, generation: 1 }));
  return made.runtime;
}

/** A camera over the starter kitchen, looking straight down at its middle. */
function camera(): OrthographicCamera {
  const c = new OrthographicCamera(-8, 8, 6, -6, 0.1, 100);
  c.position.set(7, 20, 5);
  c.up.set(0, 0, -1);
  c.lookAt(7, 0, 5);
  c.updateProjectionMatrix();
  return c;
}

describe("WorldLabels", () => {
  beforeEach(() => useLanguage.getState().setLang("en"));
  afterEach(() => {
    for (const d of disposers.reverse()) d();
    disposers = [];
    act(() => {
      useRuntimeHolder.setState({ runtime: null });
      useTargetStore.getState().set(null);
      useMatchHud.getState().reset();
      useSettings.setState({ value: DEFAULT_SETTINGS });
    });
    clearFrame();
    vi.useRealTimers();
  });

  it("never squeezes a name tag: the tag keeps its full width and only a long name is cut with an ellipsis", () => {
    const css = readFileSync(join(import.meta.dirname, "WorldLabels.module.css"), "utf8");
    const rule = (name: string) => new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    // The anchor is a zero-width flex box: without flex-shrink: 0 an overflow-hidden tag shrinks
    // to its padding and shows half a letter.
    expect(rule("nametag")).toMatch(/flex-shrink:\s*0/);
    expect(rule("nametagText")).toMatch(/max-width:\s*calc\(8\.75 \* var\(--kc-unit\)\)/);
    expect(rule("nametagText")).toMatch(/overflow:\s*hidden/);
    expect(rule("nametagText")).toMatch(/text-overflow:\s*ellipsis/);
    mount();
    render(<WorldLabels />);
    const tag = screen.getByTestId("nametag-0");
    expect(tag.className).toContain("nametag");
    // The name ellipsises; "(you)" is its own span that never shrinks; and no forced case.
    expect(tag.querySelector("[class*=nametagText]")).toHaveTextContent(/^Chef 1$/);
    expect(tag.querySelector("[class*=nametagSuffix]")).toHaveTextContent("(you)");
    expect(rule("nametagSuffix")).toMatch(/flex-shrink:\s*0/);
    expect(tag.className).not.toContain("kc-upper");
    expect(tag.querySelector("[class*=nametagText]")).toHaveAttribute("title", "Chef 1");
  });

  it("paints the prompt above stack counts and rings, under score pops and name tags, and bubbles on top", () => {
    const css = readFileSync(join(import.meta.dirname, "WorldLabels.module.css"), "utf8");
    /** The layer of the anchor holding `name`; 0 (document order) when no rule lifts it. */
    const layer = (name: string) =>
      Number(
        new RegExp(`\\.anchor:has\\(> \\.${name}\\)[^{]*\\{[^}]*z-index:\\s*(\\d+)`).exec(
          css,
        )?.[1] ?? 0,
      );
    expect(layer("stack")).toBe(0);
    expect(/\.anchor\s*\{([^}]*)\}/.exec(css)?.[1]).not.toMatch(/z-index/); // rings included
    expect(layer("prompt")).toBeGreaterThan(0);
    expect(layer("pop")).toBeGreaterThan(layer("prompt"));
    expect(layer("nametag")).toBeGreaterThan(layer("pop"));
    expect(layer("bubble")).toBeGreaterThan(layer("nametag"));
  });

  it("lets my own tag go once play is under way, and shows it again when I come back to the window", () => {
    vi.useFakeTimers();
    const register = vi.spyOn(anchors, "register");
    const runtime = mount();
    render(<WorldLabels />);
    publishFrame(runtime.frame(1000));
    const tag = screen.getByTestId("nametag-0");
    const out = new Vector3();
    /** Whether it is still a label that others keep clear of. */
    const there = () => register.mock.calls.findLast(([id]) => id === "name-0")?.[2](out);
    act(() => vi.advanceTimersByTime(TAGS_WHOLE_MS - 1));
    expect(tag.className).not.toContain("nametagLeaving");
    act(() => vi.advanceTimersByTime(1));
    expect(tag.className).toContain("nametagLeaving");
    expect(there()).toBe(true);
    act(() => vi.advanceTimersByTime(180));
    expect(there()).toBe(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(tag.className).not.toContain("nametagLeaving");
    expect(there()).toBe(true);
    act(() => vi.advanceTimersByTime(TAG_AGAIN_MS + 180));
    expect(there()).toBe(false);
    register.mockRestore();
  });

  it("keeps my tag its full time under StrictMode's second run of the effects", () => {
    vi.useFakeTimers();
    mount();
    render(
      <StrictMode>
        <WorldLabels />
      </StrictMode>,
    );
    act(() => vi.advanceTimersByTime(TAGS_WHOLE_MS - 1));
    expect(screen.getByTestId("nametag-0").className).not.toContain("nametagLeaving");
  });

  it("shortens the other chefs' tags at the same time, never mine", () => {
    vi.useFakeTimers();
    const runtime = mount();
    render(<WorldLabels />);
    publishFrame(runtime.frame(1000));
    expect(screen.getByTestId("nametag-1").className).not.toContain("nametagShort");
    act(() => vi.advanceTimersByTime(TAGS_WHOLE_MS));
    expect(screen.getByTestId("nametag-1").className).toContain("nametagShort");
    expect(screen.getByTestId("nametag-0").className).not.toContain("nametagShort");
  });

  it("keeps the prompt clear of every chef's name tag, and of its own chef only when it has a target", () => {
    const register = vi.spyOn(anchors, "register");
    const runtime = mount();
    render(<WorldLabels />);
    act(() => useTargetStore.getState().set(takePork));
    publishFrame(runtime.frame(1000));
    const place = register.mock.calls.find(([id]) => id === "prompt")?.[3]?.place;
    expect(place?.avoidGroups).toEqual(["nametag", "held-ring"]);
    expect(register.mock.calls.find(([id]) => id === "name-0")?.[3]?.group).toBe("nametag");
    const out = new Vector3();
    // a target at a station: the acting chef is drawn near it, so the prompt keeps clear of the chef
    expect(place?.avoid?.(out)).toBe(true);
    // no target: the prompt already sits over the chef's head, so there is no chef to avoid
    act(() =>
      useTargetStore
        .getState()
        .set({ ...takePork, target: null, interact: { kind: "reject", reason: "no_target" } }),
    );
    expect(place?.avoid?.(out)).toBe(false);
    register.mockRestore();
  });

  it("uses a compact name tag in a 640×360 window, and the usual one otherwise", () => {
    const css = readFileSync(join(import.meta.dirname, "WorldLabels.module.css"), "utf8");
    const rule = (name: string) => new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    // The type is already the smallest token (micro); the saving is in padding and name width.
    expect(rule("nametagCompact")).toMatch(/padding:\s*0\s+var\(--kc-space-2\)/);
    expect(rule("nametagCompact")).toMatch(/letter-spacing:\s*0/);
    expect(css).toMatch(/\.nametagCompact\s+\.nametagText\s*\{[^}]*max-width:\s*96px/);
    mount();
    const { unmount } = render(<WorldLabels />);
    expect(screen.getByTestId("nametag-0").className).not.toContain("nametagCompact");
    unmount();
    const size = { innerWidth: window.innerWidth, innerHeight: window.innerHeight };
    Object.assign(window, { innerWidth: 640, innerHeight: 360 });
    try {
      render(<WorldLabels />);
      const tag = screen.getByTestId("nametag-0");
      expect(tag.className).toContain("nametagCompact");
      expect(tag).toHaveTextContent(/\(you\)$/);
    } finally {
      Object.assign(window, size);
    }
  });

  it("shows the prompt with its kind and the bound key: Take Pork / Lấy Thịt heo", () => {
    mount();
    render(<WorldLabels />);
    act(() => useTargetStore.getState().set(takePork));
    const prompt = screen.getByTestId("hud-prompt");
    expect(prompt).toHaveAttribute("data-e", "takeFromCrate");
    expect(prompt).toHaveAttribute("data-space", "");
    expect(prompt).toHaveTextContent("Take Pork");
    expect(prompt).toHaveTextContent(/^ETake Pork$/);
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("hud-prompt")).toHaveTextContent("Lấy Thịt heo");
  });

  it("shows the player's current binding for E and Space", () => {
    mount();
    act(() =>
      useSettings.setState({
        value: { ...DEFAULT_SETTINGS, keyBindings: { interact: ["KeyF"], prepare: ["KeyJ"] } },
      }),
    );
    render(<WorldLabels />);
    act(() => useTargetStore.getState().set({ ...takePork, prep: "chop" }));
    const prompt = screen.getByTestId("hud-prompt");
    expect(prompt).toHaveAttribute("data-space", "chop");
    expect(prompt).toHaveTextContent(/^FTake PorkJChop$/);
  });

  it("hides E for a reject (empty data-e, no text)", () => {
    mount();
    render(<WorldLabels />);
    act(() =>
      useTargetStore.getState().set({
        ...takePork,
        interact: { kind: "reject", reason: "occupied" },
        subject: null,
      }),
    );
    const prompt = screen.getByTestId("hud-prompt");
    expect(prompt).toHaveAttribute("data-e", "");
    expect(prompt).toHaveTextContent(/^$/);
  });

  it("tags every present chef, me with (you)", () => {
    mount();
    render(<WorldLabels />);
    expect(screen.getByTestId("nametag-0")).toHaveTextContent(/^Chef 1 \(you\)$/);
    expect(screen.getByTestId("nametag-1")).toHaveTextContent(/^Chef 2$/);
  });

  it("is positioned by the scene's projection, not by React, and never takes the pointer", () => {
    const runtime = mount();
    render(<WorldLabels />);
    expect(screen.getByTestId("world-labels")).toHaveStyle({ pointerEvents: "none" });
    const tag = screen.getByTestId("nametag-0").parentElement as HTMLElement;
    expect(tag.style.visibility).toBe("hidden");
    publishFrame(runtime.frame(1000));
    anchors.project(camera(), { width: 1280, height: 720 });
    expect(tag.style.visibility).toBe("visible");
    expect(tag.style.transform).toMatch(/^translate3d\(\d+px, \d+px, 0px\)$/);
  });

  it("shows nothing during the countdown, for a spectator, or after the end", () => {
    mount({ startsAtTick: 400 });
    const { rerender } = render(<WorldLabels />);
    expect(screen.queryByTestId("hud-prompt")).toBeNull();
    disposers.forEach((d) => d());
    disposers = [];

    mount({ user: "00000000-0000-4000-8000-0000000000ff" });
    rerender(<WorldLabels />);
    expect(screen.queryByTestId("hud-prompt")).toBeNull();
    expect(screen.queryByTestId("nametag-1")).toBeNull();

    mount();
    rerender(<WorldLabels />);
    expect(screen.getByTestId("hud-prompt")).toBeInTheDocument();
    act(() => useMatchHud.getState().set({ phase: "ended" }));
    expect(screen.queryByTestId("hud-prompt")).toBeNull();
  });

  it("shows nothing once my chef has left the match", () => {
    const runtime = mount();
    render(<WorldLabels />);
    expect(screen.getByTestId("hud-prompt")).toBeInTheDocument();
    act(() => runtime.onSnapshot(makeDelta(201, { players: [makePlayerSnap(1)] })));
    expect(screen.queryByTestId("hud-prompt")).toBeNull();
  });

  it("unregisters its anchors on unmount and starts afresh for a new generation", () => {
    mount();
    const { unmount } = render(<WorldLabels />);
    expect(anchors.size).toBeGreaterThan(0);
    const before = screen.getByTestId("nametag-0");
    mount();
    act(() => useRuntimeHolder.setState({ generation: 2 }));
    expect(screen.getByTestId("nametag-0")).not.toBe(before);
    unmount();
    expect(anchors.size).toBe(0);
  });

  it("rings a station while it has a progress indicator, and writes the value without a new ring", () => {
    const board = 0;
    const runtime = mount();
    const boardId = runtime.level.stations.find((s) => s.type === "board")?.id ?? board;
    render(<WorldLabels />);
    expect(screen.queryByTestId(`ring-${boardId}`)).toBeNull();
    const pork = (progress: number) => ({
      id: 30,
      def: "pork",
      progress,
      loc: { t: "station", id: boardId } as const,
    });
    act(() => runtime.onSnapshot(makeDelta(201, { items: [pork(40)] })));
    const ring = screen.getByTestId(`ring-${boardId}`);
    expect(ring).toHaveAttribute("data-variant", "progress");
    const fill = ring.querySelector("path[data-ring-fill]");
    const offset40 = fill?.getAttribute("stroke-dashoffset");
    act(() => runtime.onSnapshot(makeDelta(202, { items: [pork(80)] })));
    expect(screen.getByTestId(`ring-${boardId}`)).toBe(ring);
    expect(fill?.getAttribute("stroke-dashoffset")).not.toBe(offset40);
  });

  it("counts the plates on a plate stack", () => {
    const runtime = mount();
    const stack = stationIdAt(runtime, 2, 8);
    render(<WorldLabels />);
    act(() => runtime.onSnapshot(makeDelta(201, { stations: [{ id: stack, plates: 3 }] })));
    expect(screen.getByTestId(`stack-${stack}-plate`)).toHaveTextContent("×3");
  });

  it("counts the plates and the bowls on a dish rack, each kind on its own", () => {
    const runtime = mount();
    const rack = stationIdAt(runtime, 3, 8);
    render(<WorldLabels />);
    act(() =>
      runtime.onSnapshot(makeDelta(201, { stations: [{ id: rack, plates: 2, bowls: 3 }] })),
    );
    expect(screen.getByTestId(`rack-${rack}-plate`)).toHaveTextContent("×2");
    expect(screen.getByTestId(`rack-${rack}-bowl`)).toHaveTextContent("×3");
    act(() => runtime.onSnapshot(makeDelta(204, { stations: [{ id: rack, bowls: 1 }] })));
    expect(screen.queryByTestId(`rack-${rack}-plate`)).toBeNull();
    expect(screen.getByTestId(`rack-${rack}-bowl`)).toHaveTextContent("×1");
  });

  it("counts a washed dish when it lies on the pile, not while it is on its way there", () => {
    const runtime = mount();
    const rack = stationIdAt(runtime, 3, 8);
    const drawn = { plate: 1, bowl: 0 };
    const off = registerSceneLookup(
      {
        stationProxy: () => null,
        itemObject: () => null,
        itemAnchor: (_id, out) => (out.set(3.5, 0.8, 8.5), true),
        ringAnchor: () => false,
        pileTop: (_id, kind, out) => (out.set(3.5, 0.8, 8.5), drawn[kind] > 0),
        pileCount: (_id, kind) => drawn[kind],
      },
      1,
    );
    disposers.push(off);
    const frame = () => act(() => anchors.project(camera(), { width: 1280, height: 720 }));
    render(<WorldLabels />);
    act(() => runtime.onSnapshot(makeDelta(201, { stations: [{ id: rack, plates: 1 }] })));
    frame();
    act(() =>
      runtime.onSnapshot(makeDelta(204, { stations: [{ id: rack, plates: 2, bowls: 1 }] })),
    );
    frame();
    expect(screen.getByTestId(`rack-${rack}-plate`)).toHaveTextContent("×1");
    expect(screen.getByTestId(`rack-${rack}-bowl`).style.visibility).toBe("hidden");
    Object.assign(drawn, { plate: 2, bowl: 1 });
    frame();
    expect(screen.getByTestId(`rack-${rack}-plate`)).toHaveTextContent("×2");
    expect(screen.getByTestId(`rack-${rack}-bowl`).style.visibility).toBe("visible");
    expect(screen.getByTestId(`rack-${rack}-bowl`)).toHaveTextContent("×1");
  });

  it("hides a station label the scene lookup does not know instead of drawing it at the origin", () => {
    const runtime = mount();
    const stack = stationIdAt(runtime, 2, 8);
    render(<WorldLabels />);
    act(() => runtime.onSnapshot(makeDelta(201, { stations: [{ id: stack, plates: 3 }] })));
    const label = screen.getByTestId(`stack-${stack}-plate`);
    anchors.project(camera(), { width: 1280, height: 720 });
    expect(label.style.visibility).toBe("visible");
    const off = registerSceneLookup(
      {
        stationProxy: () => null,
        itemObject: () => null,
        itemAnchor: () => false,
        ringAnchor: () => false,
        pileTop: () => false,
        pileCount: () => null,
      },
      1,
    );
    disposers.push(off);
    anchors.project(camera(), { width: 1280, height: 720 });
    expect(label.style.visibility).toBe("hidden");
  });

  it("says that filled bread needs a plate when the window refuses it, and nothing for an empty plate", () => {
    const runtime = mount();
    const held = { t: "held", slot: 0 } as const;
    act(() =>
      runtime.onSnapshot(
        makeDelta(201, {
          items: [
            { id: 40, def: "bread", state: "cooked", method: "grill", loc: held },
            {
              id: 41,
              def: "egg",
              state: "cooked",
              method: "fry",
              loc: { t: "in", item: 40, index: 0 },
            },
          ],
        }),
      ),
    );
    render(<WorldLabels />);
    const refuse = () =>
      act(() => runtime.onEvents([{ e: "interactRejected", slot: 0, reason: "nothing_to_serve" }]));
    refuse();
    expect(screen.getByTestId("bubble-0")).toHaveTextContent("Needs a plate!");
    act(() =>
      runtime.onSnapshot(
        makeDelta(202, { items: [{ id: 42, def: "plate", loc: held }], removedItems: [40, 41] }),
      ),
    );
    act(() => useRuntimeHolder.setState({ generation: 2 }));
    refuse();
    expect(screen.queryByTestId("bubble-0")).toBeNull();
  });

  it("does not ask for a plate when the filled bread is no dish of this menu", () => {
    const runtime = mount();
    // The starter kitchen sells banh mi with pork and cucumber, not with pork alone.
    act(() =>
      runtime.onSnapshot(
        makeDelta(201, {
          items: [
            { id: 40, def: "bread", state: "cooked", method: "grill", loc: { t: "held", slot: 0 } },
            {
              id: 41,
              def: "pork",
              state: "cooked",
              method: "grill",
              loc: { t: "in", item: 40, index: 0 },
            },
          ],
        }),
      ),
    );
    render(<WorldLabels />);
    act(() => runtime.onEvents([{ e: "interactRejected", slot: 0, reason: "nothing_to_serve" }]));
    expect(screen.queryByTestId("bubble-0")).toBeNull();
  });

  it("shows a rejected-dish bubble for 1.5 s, a done ring for 0.6 s and a score pop", () => {
    vi.useFakeTimers();
    const runtime = mount();
    const boardId = runtime.level.stations.find((s) => s.type === "board")?.id ?? 0;
    act(() =>
      runtime.onSnapshot(
        makeDelta(201, {
          items: [{ id: 30, def: "pork", state: "chopped", loc: { t: "station", id: boardId } }],
        }),
      ),
    );
    const register = vi.spyOn(anchors, "register");
    render(<WorldLabels />);
    act(() =>
      runtime.onEvents([
        { e: "dishRejected", slot: 1 },
        { e: "chopDone", itemId: 30 },
        { e: "orderServed", id: 1, slot: 0, base: 40, tip: 10, combo: 1, total: 50 },
      ]),
    );
    expect(screen.getByTestId("bubble-1")).toHaveTextContent("Nobody ordered that!");
    // over the chef's head, clear of every name tag
    const bubble = register.mock.calls.find((call) => call[1] === screen.getByTestId("bubble-1"));
    expect(bubble?.[3]?.place).toEqual(BUBBLE_PLACE);
    register.mockRestore();
    expect(screen.getByTestId(`done-${boardId}`)).toBeInTheDocument();
    expect(screen.getByTestId("score-pop")).toHaveTextContent("+50");
    act(() => vi.advanceTimersByTime(DONE_RING_MS));
    expect(screen.queryByTestId(`done-${boardId}`)).toBeNull();
    expect(screen.getByTestId("bubble-1")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(BUBBLE_MS - DONE_RING_MS));
    expect(screen.queryByTestId("bubble-1")).toBeNull();
    expect(screen.queryByTestId("score-pop")).toBeNull();
  });

  describe("the arrow over the serving window", () => {
    const eggRoll = [
      makeItemSnap(1, { t: "held", slot: 0 }, { def: "plate" }),
      makeItemSnap(
        2,
        { t: "in", item: 1, index: 0 },
        { def: "bread", state: "cooked", method: "grill" },
      ),
      makeItemSnap(
        3,
        { t: "in", item: 1, index: 1 },
        { def: "egg", state: "cooked", method: "fry" },
      ),
    ];
    const order = makeOrderSnap(1, { recipeId: "banh-mi-egg" });
    const arrows = () => screen.queryAllByTestId("hand-in-arrow");
    const shown = () => arrows().map((a) => a.dataset.shown);

    it("has one arrow for the two windows side by side, shown only while the dish is ordered", () => {
      const runtime = mount({ items: eggRoll });
      render(<WorldLabels />);
      expect(shown()).toEqual(["false"]);
      act(() => runtime.onSnapshot(makeDelta(201, { orders: [order] })));
      expect(shown()).toEqual(["true"]);
      act(() => runtime.onSnapshot(makeDelta(202, { orders: [] })));
      expect(shown()).toEqual(["false"]);
    });

    it("comes when my chef picks the dish up, and goes when it is put down", () => {
      const [plate, ...filling] = eggRoll as [(typeof eggRoll)[number], ...typeof eggRoll];
      const onCounter = (id: number) => ({ ...plate, loc: { t: "station" as const, id } });
      const counter = 1;
      const runtime = mount({ items: [onCounter(counter), ...filling] });
      render(<WorldLabels />);
      act(() => runtime.onSnapshot(makeDelta(201, { orders: [order] })));
      expect(shown()).toEqual(["false"]);
      act(() => runtime.onSnapshot(makeDelta(202, { items: [plate] })));
      expect(shown()).toEqual(["true"]);
      act(() => runtime.onSnapshot(makeDelta(203, { items: [onCounter(counter)] })));
      expect(shown()).toEqual(["false"]);
    });

    it("comes when the last ingredient goes onto the plate already in my hands", () => {
      const [plate, bread, egg] = eggRoll as [
        (typeof eggRoll)[number],
        (typeof eggRoll)[number],
        (typeof eggRoll)[number],
      ];
      const runtime = mount({ items: [plate, bread] });
      render(<WorldLabels />);
      act(() => runtime.onSnapshot(makeDelta(201, { orders: [order] })));
      expect(shown()).toEqual(["false"]);
      act(() => runtime.onSnapshot(makeDelta(202, { items: [egg] })));
      expect(shown()).toEqual(["true"]);
    });

    it("goes while my chef is knocked out, the dish still in hand", () => {
      const runtime = mount({ items: eggRoll });
      render(<WorldLabels />);
      act(() => runtime.onSnapshot(makeDelta(201, { orders: [order] })));
      expect(shown()).toEqual(["true"]);
      const flags = PLAYER_FLAG.connected | PLAYER_FLAG.out;
      const players = [makePlayerSnap(0, { flags }), makePlayerSnap(1)];
      act(() => runtime.onSnapshot(makeDelta(202, { players })));
      expect(shown()).toEqual(["false"]);
    });

    it("goes while the prompt at that window offers to serve", () => {
      const runtime = mount({ items: eggRoll });
      render(<WorldLabels />);
      act(() => runtime.onSnapshot(makeDelta(201, { orders: [order] })));
      const serveAt = (x: number, y: number): Prompt => ({
        target: { kind: "station", stationId: stationIdAt(runtime, x, y) },
        interact: { kind: "serve" },
        prep: null,
        subject: null,
      });
      act(() => useTargetStore.getState().set(serveAt(7, 1)));
      expect(shown()).toEqual(["false"]);
      act(() => useTargetStore.getState().set(takePork));
      expect(shown()).toEqual(["true"]);
    });

    it("follows the middle of the pair, above the counters", () => {
      const runtime = mount({ items: eggRoll });
      const register = vi.spyOn(anchors, "register");
      render(<WorldLabels />);
      const call = register.mock.calls.find((c) => c[0].startsWith("hand-in-"));
      const at = new Vector3();
      expect(call?.[2](at)).toBe(true);
      const lookup = createBlockoutLookup(runtime.level);
      const top = new Vector3();
      lookup.itemAnchor(stationIdAt(runtime, 7, 1), top);
      expect(at.x).toBeCloseTo(7); // the windows are tiles 6 and 7
      expect(at.y).toBeCloseTo(top.y + HAND_IN_LIFT);
      lookup.dispose();
      register.mockRestore();
    });
  });

  describe("while a chef is knocked out", () => {
    const { connected, out } = PLAYER_FLAG;
    const players = (mine: number, other: number) => [
      makePlayerSnap(0, { x: 350, y: 250, flags: mine }),
      makePlayerSnap(1, { x: 1050, y: 650, flags: other }),
    ];

    it("has no name tag for it, and keeps the others' and the rest of the labels", () => {
      const runtime = mount({ stations: [{ id: 1, plates: 0 }] });
      render(<WorldLabels />);
      expect(screen.getByTestId("nametag-1")).toBeInTheDocument();
      act(() =>
        runtime.onSnapshot(makeDelta(203, { players: players(connected, connected | out) })),
      );
      expect(screen.queryByTestId("nametag-1")).toBeNull();
      expect(screen.getByTestId("nametag-0")).toBeInTheDocument();
      // Mine goes the same way, and I still see everybody else's.
      act(() =>
        runtime.onSnapshot(makeDelta(206, { players: players(connected | out, connected) })),
      );
      expect(screen.queryByTestId("nametag-0")).toBeNull();
      expect(screen.getByTestId("nametag-1")).toBeInTheDocument();
      expect(screen.getByTestId("hud-prompt")).toBeEmptyDOMElement();
    });

    it("shows my whole tag again for a moment at my return", () => {
      vi.useFakeTimers();
      const runtime = mount();
      render(<WorldLabels />);
      act(() => vi.advanceTimersByTime(TAGS_WHOLE_MS + 500));
      expect(screen.getByTestId("nametag-0").className).toContain("nametagLeaving");
      act(() =>
        runtime.onSnapshot(makeDelta(203, { players: players(connected | out, connected) })),
      );
      act(() => runtime.onSnapshot(makeDelta(206, { players: players(connected, connected) })));
      expect(screen.getByTestId("nametag-0").className).not.toContain("nametagLeaving");
      act(() => vi.advanceTimersByTime(TAG_AGAIN_MS));
      expect(screen.getByTestId("nametag-0").className).toContain("nametagLeaving");
    });

    it("hides what hangs on it at once, and nothing makes room for it", () => {
      const register = vi.spyOn(anchors, "register");
      const runtime = mount({
        items: [
          makeItemSnap(1, { t: "held", slot: 1 }, { def: "pot" }),
          makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "rice", progress: 40 }),
        ],
      });
      render(<WorldLabels />);
      publishFrame(runtime.frame(1000));
      const held = register.mock.calls.findLast(([id]) => id === "held-ring-1");
      expect(held?.[2](new Vector3())).toBe(true);
      act(() => runtime.onEvents([{ e: "dishRejected", slot: 1, reason: "no_order" } as never]));
      act(() =>
        runtime.onSnapshot(makeDelta(203, { players: players(connected, connected | out) })),
      );
      const frame = runtime.frame(1000);
      publishFrame(frame);
      const at = new Vector3();
      const bubble = register.mock.calls.findLast(([id]) => id.startsWith("fx-"));
      expect(bubble?.[2](at)).toBe(false);
      expect(held?.[2](at)).toBe(false);
      const slots: unknown[] = [];
      listObstacles(runtime.view, frame.chefs, (...a) => void slots.push(a[6]), null);
      expect(slots).toEqual([0]);
      register.mockRestore();
    });
  });

  it("rings a burning floor tile while it is sprayed, over the tile, with its progress", () => {
    const register = vi.spyOn(anchors, "register");
    const env = (progress: number) => [
      {
        id: "eruption",
        phase: 0,
        since: 181,
        fires: [[6, 5, progress] as [number, number, number]],
      },
    ];
    const runtime = mount({ level: LEVEL_QUIET_VOLCANO, env: env(0) });
    render(<WorldLabels />);
    expect(screen.queryByTestId("fire-ring-6,5")).toBeNull();
    act(() => runtime.onSnapshot(makeDelta(203, { env: env(20) })));
    const ring = screen.getByTestId("fire-ring-6,5");
    expect(ring).toHaveAttribute("data-variant", "progress"); // the green one
    const at = new Vector3();
    expect(register.mock.calls.find(([id]) => id === "fire-ring-6,5")?.[2](at)).toBe(true);
    expect(at.toArray()).toEqual([6.5, FIRE_RING_LIFT, 5.5]);
    const before = ring.innerHTML;
    act(() => runtime.onSnapshot(makeDelta(206, { env: env(80) })));
    expect(ring.innerHTML).not.toBe(before);
    act(() =>
      runtime.onSnapshot(makeDelta(209, { env: [{ id: "eruption", phase: 0, since: 181 }] })),
    );
    expect(screen.queryByTestId("fire-ring-6,5")).toBeNull();
    register.mockRestore();
  });
});

describe("the labels of a chef drawn larger than its model", () => {
  /** The top of the tallest hat of the chef models, above the floor. */
  const HAT_TOP = 1.36;

  it("puts the name tag well over the hat and the ring on the vessel where it is now held", () => {
    expect(NAME_LIFT - HAT_TOP * MATCH_CHEF_SCALE).toBeGreaterThan(0.7);
    expect(HELD_RING_LIFT).toBeCloseTo(1.05 * MATCH_CHEF_SCALE, 12);
    expect(HELD_RING_FORWARD).toBeCloseTo(0.42 * MATCH_CHEF_SCALE, 12);
  });
});
