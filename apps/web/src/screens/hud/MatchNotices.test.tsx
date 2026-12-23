import { act, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join as pathOf } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import { LEVEL_QUIET_VOLCANO } from "../../game/testing/levels";
import { makeDelta, makeKeyframe, makePlayerSnap } from "../../game/testing/snapshots";
import { useLanguage } from "../../i18n/language";
import { PLAYER_FLAG, type PlayerSnap } from "../../net/protocol";
import { makeTestRuntime, type TestRuntime } from "../../scene/testing/testRuntime";
import { useMatchHud } from "../../state/matchHud";
import { Hud } from "./Hud";

const { connected, out } = PLAYER_FLAG;
const chefs = (mine: number, other = connected): PlayerSnap[] => [
  makePlayerSnap(0, { flags: mine }),
  makePlayerSnap(1, { flags: other }),
];
const volcano = (phase: number, since = 400) => [{ id: "eruption", phase, since }];

let made: TestRuntime[] = [];

/** The HUD of a match that is joined at tick 400 with these chefs and this volcano. */
function join(players: PlayerSnap[], phase = 0): TestRuntime {
  const rt = makeTestRuntime({
    level: LEVEL_QUIET_VOLCANO,
    keyframe: makeKeyframe(400, { players, env: volcano(phase) }),
  });
  made.push(rt);
  act(() => useRuntimeHolder.setState({ runtime: rt.runtime }));
  return rt;
}
const apply = (rt: TestRuntime, tick: number, players: PlayerSnap[], phase?: number): void =>
  act(() =>
    rt.runtime.onSnapshot(
      makeDelta(tick, { players, ...(phase === undefined ? {} : { env: volcano(phase, tick) }) }),
    ),
  );
const ouch = () => screen.queryByTestId("hud-knocked-out");
const eruption = () => screen.queryByTestId("hud-eruption");

beforeEach(() => useLanguage.getState().setLang("en"));
afterEach(() => {
  act(() => {
    useRuntimeHolder.setState({ runtime: null });
    useMatchHud.getState().reset();
  });
  for (const rt of made) rt.dispose();
  made = [];
});

describe("the message of a knock-out", () => {
  it("shows from the snapshot that says I am out to the one that brings me back", () => {
    const rt = join(chefs(connected));
    render(<Hud />);
    expect(ouch()).toBeNull();
    apply(rt, 403, chefs(connected | out));
    expect(ouch()).toHaveTextContent("Ouch! Back in a moment…");
    apply(rt, 406, chefs(connected | out));
    expect(ouch()).toBeInTheDocument();
    apply(rt, 523, chefs(connected));
    expect(ouch()).toBeNull();
  });

  it("is not for another chef", () => {
    const rt = join(chefs(connected));
    render(<Hud />);
    apply(rt, 403, chefs(connected, connected | out));
    expect(ouch()).toBeNull();
  });

  it("is there at once when I come back to the match while out, without a word from a snapshot", () => {
    join(chefs(connected | out));
    render(<Hud />);
    expect(ouch()).toBeInTheDocument();
  });
});

describe("the banner of an eruption", () => {
  it("shows with its sign during the rumble only", () => {
    const rt = join(chefs(connected));
    render(<Hud />);
    expect(eruption()).toBeNull();
    apply(rt, 403, chefs(connected), 1);
    expect(eruption()).toHaveTextContent("Eruption! Watch the shadows!");
    expect(eruption()?.querySelector("svg")).not.toBeNull();
    apply(rt, 583, chefs(connected), 2);
    expect(eruption()).toBeNull();
    apply(rt, 700, chefs(connected), 0);
    expect(eruption()).toBeNull();
  });

  it("is there after a rejoin in the middle of a rumble, and not in the middle of the embers", () => {
    join(chefs(connected), 1);
    render(<Hud />);
    expect(eruption()).toBeInTheDocument();
    join(chefs(connected), 2);
    expect(eruption()).toBeNull();
  });

  it("stands with the message of a knock-out, in the player's language", () => {
    useLanguage.getState().setLang("vi");
    join(chefs(connected | out), 1);
    render(<Hud />);
    expect(eruption()).toHaveTextContent("Núi lửa phun! Coi chừng bóng đổ!");
    expect(ouch()).toHaveTextContent("Ối! Quay lại ngay đây…");
  });
});

describe("both", () => {
  it("are read out politely, from a region that is always there", () => {
    const rt = join(chefs(connected));
    render(<Hud />);
    const region = screen.getByTestId("hud-notices");
    expect(region).toHaveAttribute("role", "status");
    expect(region).toBeEmptyDOMElement();
    apply(rt, 403, chefs(connected | out), 1);
    expect(screen.getByTestId("hud-notices")).toBe(region);
    expect(region.children).toHaveLength(2);
  });

  it("go when the match ends", () => {
    join(chefs(connected | out), 1);
    render(<Hud />);
    act(() => useMatchHud.getState().set({ phase: "ended" }));
    expect(screen.getByTestId("hud-notices")).toBeEmptyDOMElement();
  });

  it("have rules in the CSS source that put them below the cards, take no pointer and floor the type at 14 px", () => {
    const css = readFileSync(pathOf(import.meta.dirname, "MatchNotices.module.css"), "utf8");
    expect(css).toMatch(/top:\s*calc\(var\(--hud-top\) \+ 136px \* var\(--hud-scale\)\)/);
    expect(css).not.toMatch(/pointer-events:\s*auto/);
    expect(css).toMatch(/font-size:\s*max\(18px, 14px \/ var\(--hud-scale\)\)/);
  });
});
