import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BINDINGS } from "../../game/bindings";
import { InputSampler } from "../../game/inputSampler";
import { inputSampler } from "../../game/matchController";
import { MatchRuntime } from "../../game/runtime";
import {
  makeDelta,
  makeKeyframe,
  makeMatchStart,
  makePlayerSnap,
  TEST_USER_IDS,
} from "../../game/testing/snapshots";
import { useLanguage } from "../../i18n/language";
import type { InputMsg } from "../../net/protocol";
import { useMatchHud } from "../../state/matchHud";
import { useRoom } from "../../state/room";
import { useSettings } from "../../state/settings";
import { TimerBox } from "../hud/TimerBox";
import { SettingsOverlay } from "./SettingsOverlay";

const mocks = vi.hoisted(() => ({ leave: vi.fn() }));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));

const STARTS_AT = 181;
const FRAME_MS = 16.667;
const level = loadLevel(getLevel("starter-kitchen"), 2);
const players = () =>
  [0, 1].map((slot) => {
    const spawn = level.spawns[slot]!;
    return makePlayerSnap(slot, { x: spawn.x * 100 + 50, y: spawn.y * 100 + 50 });
  });

interface Game {
  runtime: MatchRuntime;
  sent: InputMsg[];
  now: { t: number };
  frames(n: number): void;
}

/** A real runtime on a fake clock, with the sampler suspended by the HUD flags like the match controller does. */
function startMatch(): Game {
  const now = { t: 10_000 };
  const sent: InputMsg[] = [];
  const sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
  sampler.attach();
  sampler.setBlockDefaults(true);
  useMatchHud.subscribe((s, prev) => {
    if (s.overlayOpen !== prev.overlayOpen) {
      if (s.overlayOpen) sampler.suspend("overlay");
      else sampler.resume("overlay");
    }
  });
  const runtime = new MatchRuntime({
    start: makeMatchStart({
      startsAtTick: STARTS_AT,
      keyframe: makeKeyframe(0, { timeLeft: 180, players: players() }),
    }),
    myUserId: TEST_USER_IDS[0],
    sampler,
    send: (m) => sent.push(m),
    isConnected: () => true,
    requestResync: () => undefined,
    nowMs: () => now.t,
  });
  teardown.push(() => {
    runtime.dispose();
    sampler.detach();
  });
  const game: Game = {
    runtime,
    sent,
    now,
    frames: (n) => {
      for (let i = 0; i < n; i++) {
        now.t += FRAME_MS;
        runtime.frame(now.t);
      }
    },
  };
  now.t += 50;
  runtime.onSnapshot(makeDelta(STARTS_AT, { players: players(), timeLeft: 180 }));
  return game;
}

let teardown: (() => void)[] = [];

const key = (type: "keydown" | "keyup", code: string) =>
  act(
    () =>
      void window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true })),
  );

beforeEach(() => {
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useRoom.getState().setRoom({
    code: "ABC234",
    phase: "playing",
    hostUserId: TEST_USER_IDS[0],
    levelId: "starter-kitchen",
    players: [],
    matchId: null,
  });
  mocks.leave.mockResolvedValue({ ok: true, value: null });
  inputSampler.attach();
  inputSampler.resume("notPlaying");
});
afterEach(() => {
  inputSampler.detach();
  inputSampler.suspend("notPlaying");
  teardown.forEach((f) => f());
  teardown = [];
  useMatchHud.getState().reset();
  useRoom.getState().setRoom(null);
  vi.clearAllMocks();
});

describe("SettingsOverlay", () => {
  it("is closed by default and the gear state opens it", () => {
    render(<SettingsOverlay />);
    expect(screen.queryByTestId("settings-overlay")).toBeNull();
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    expect(screen.getByTestId("settings-overlay")).toBeInTheDocument();
    expect(screen.getByText("The match keeps going while this is open!")).toBeInTheDocument();
  });

  it("the match keeps running while it is open: zero inputs go out and snapshots still apply", () => {
    const g = startMatch();
    render(
      <>
        <TimerBox />
        <SettingsOverlay />
      </>,
    );
    g.frames(5);
    key("keydown", "KeyD");
    g.frames(3);
    expect(g.sent.at(-1)?.mx).toBe(1);

    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    const before = g.sent.length;
    g.frames(6);
    key("keydown", "KeyD");
    g.frames(6);
    const during = g.sent.slice(before);
    expect(during.length).toBeGreaterThanOrEqual(10);
    expect(during.every((m) => !m.mx && !m.my && !m.prep)).toBe(true);

    const seconds = screen.getByTestId("hud-timer").getAttribute("data-seconds");
    g.now.t += 50;
    act(() =>
      g.runtime.onSnapshot(makeDelta(STARTS_AT + 6, { players: players(), timeLeft: 120 })),
    );
    g.frames(2);
    expect(screen.getByTestId("hud-timer").getAttribute("data-seconds")).not.toBe(seconds);
    expect(screen.getByTestId("hud-timer")).toHaveAttribute("data-seconds", "120");
  });

  it("Escape closes it and opens it again, once per press", () => {
    render(<SettingsOverlay />);
    key("keydown", "Escape");
    expect(useMatchHud.getState().overlayOpen).toBe(true);
    expect(screen.getByTestId("settings-overlay")).toBeInTheDocument();
    key("keydown", "Escape");
    expect(useMatchHud.getState().overlayOpen).toBe(false);
    expect(screen.queryByTestId("settings-overlay")).toBeNull();
  });

  it("Escape while capturing a key does not close it", async () => {
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    await userEvent.click(screen.getByTestId("settings-tab-controls"));
    await userEvent.click(screen.getByTestId("settings-bind-throw-0"));
    expect(useMatchHud.getState().captureActive).toBe(true);
    key("keydown", "Escape");
    expect(useMatchHud.getState().overlayOpen).toBe(true);
    expect(useMatchHud.getState().captureActive).toBe(false);
    key("keydown", "Escape");
    expect(useMatchHud.getState().overlayOpen).toBe(false);
  });

  it("the close button closes it", async () => {
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    await userEvent.click(screen.getByTestId("settings-close"));
    expect(useMatchHud.getState().overlayOpen).toBe(false);
  });

  it("Leave match asks first, Escape or Stay backs out, and Leave calls roomClient.leave", async () => {
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    await userEvent.click(screen.getByTestId("settings-leave-match"));
    expect(screen.getByText("Leave the match?")).toBeInTheDocument();
    expect(mocks.leave).not.toHaveBeenCalled();
    key("keydown", "Escape");
    expect(screen.queryByText("Leave the match?")).toBeNull();
    expect(useMatchHud.getState().overlayOpen).toBe(true);

    await userEvent.click(screen.getByTestId("settings-leave-match"));
    await userEvent.click(screen.getByTestId("settings-leave-confirm"));
    expect(mocks.leave).toHaveBeenCalledTimes(1);
  });

  it("shows the error when leaving fails", async () => {
    mocks.leave.mockResolvedValue({ ok: false, code: "network" });
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    await userEvent.click(screen.getByTestId("settings-leave-match"));
    await userEvent.click(screen.getByTestId("settings-leave-confirm"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("clears the flags when the match screen goes away after the match", () => {
    const { unmount } = render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    act(() => useRoom.getState().setRoom(null));
    unmount();
    expect(useMatchHud.getState().overlayOpen).toBe(false);
  });
});
