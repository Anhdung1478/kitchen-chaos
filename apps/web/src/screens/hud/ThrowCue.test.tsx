import type { Prompt } from "@kc/game-core";
import { act, render, screen } from "@testing-library/react";
import { Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import type { MatchRuntime } from "../../game/runtime";
import { useLanguage } from "../../i18n/language";
import { anchors } from "../../scene/anchors";
import { createBlockoutLookup } from "../../scene/blockoutLookup";
import { clearFrame, publishFrame } from "../../scene/frameBus";
import { registerSceneLookup } from "../../scene/sceneLookup";
import { runtimeAt, stationIdAt } from "../../scene/testing/runtimeAt";
import { useMatchHud } from "../../state/matchHud";
import { DEFAULT_SETTINGS, useSettings } from "../../state/settings";
import { useTargetStore } from "../../state/target";
import { ThrowCue } from "./ThrowCue";

let disposers: (() => void)[] = [];

function mount(): MatchRuntime {
  const made = runtimeAt({ x: 3.5, y: 2.5, facing: 0 });
  const lookup = createBlockoutLookup(made.runtime.level);
  disposers.push(made.dispose, registerSceneLookup(lookup, 0), lookup.dispose);
  act(() => useRuntimeHolder.setState({ runtime: made.runtime, generation: 1 }));
  return made.runtime;
}

const { aim } = useTargetStore.getState();
const cue = () => screen.queryByTestId("throw-cue");

describe("ThrowCue", () => {
  beforeEach(() => useLanguage.getState().setLang("en"));
  afterEach(() => {
    act(() => {
      useRuntimeHolder.setState({ runtime: null });
      useTargetStore.getState().set(null);
      aim(null);
      useMatchHud.getState().reset();
      useSettings.setState({ value: DEFAULT_SETTINGS });
    });
    disposers.reverse().forEach((d) => d());
    disposers = [];
    clearFrame();
    vi.restoreAllMocks();
  });

  it("names the throw key over the station that would take it, and nothing on a miss", () => {
    const register = vi.spyOn(anchors, "register");
    const runtime = mount();
    render(<ThrowCue />);
    expect(cue()).toBeNull();
    const counter = stationIdAt(runtime, 3, 1);
    act(() => aim({ by: "station", stationId: counter }));
    expect(cue()).toHaveTextContent(/^QThrow$/);
    expect(cue()).toHaveAttribute("data-taker", `station ${counter}`);
    const out = new Vector3();
    expect(register.mock.lastCall?.[2](out)).toBe(true);
    expect([Math.floor(out.x), Math.floor(out.z)]).toEqual([3, 1]);
    act(() => aim({ by: "miss" }));
    expect(cue()).toBeNull();
    act(() => aim(null));
    expect(cue()).toBeNull();
  });

  it("hangs over the teammate who would catch it, in my language and with my key", () => {
    const register = vi.spyOn(anchors, "register");
    const runtime = mount();
    render(<ThrowCue />);
    act(() => {
      useLanguage.getState().setLang("vi");
      useSettings.setState({
        value: {
          ...DEFAULT_SETTINGS,
          keyBindings: { ...DEFAULT_SETTINGS.keyBindings, throw: ["KeyF"] },
        },
      });
      aim({ by: "chef", slot: 1 });
    });
    expect(cue()).toHaveTextContent(/^FNém$/);
    const out = new Vector3();
    const over = register.mock.lastCall?.[2];
    publishFrame(runtime.frame(1000));
    expect(over?.(out)).toBe(true);
    expect([out.x, out.z]).toEqual([10.5, 6.5]);
    clearFrame();
    expect(over?.(out)).toBe(false);
  });

  it("makes way for the action prompt at the station right in front of me", () => {
    const runtime = mount();
    render(<ThrowCue />);
    const stationId = stationIdAt(runtime, 3, 1);
    const put: Prompt = {
      target: { kind: "station", stationId },
      interact: { kind: "putDown" },
      prep: null,
      subject: "pork",
    };
    act(() => {
      useTargetStore.getState().set(put);
      aim({ by: "station", stationId });
    });
    expect(cue()).toBeNull();
    act(() => aim({ by: "chef", slot: 1 }));
    expect(cue()).not.toBeNull();
  });

  it("shows nothing before play or after it", () => {
    mount();
    render(<ThrowCue />);
    act(() => aim({ by: "chef", slot: 1 }));
    expect(cue()).not.toBeNull();
    act(() => useMatchHud.getState().reset());
    expect(cue()).toBeNull();
  });
});
