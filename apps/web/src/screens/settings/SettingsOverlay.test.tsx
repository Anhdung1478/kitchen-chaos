import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMatchController, inputSampler, useRuntimeHolder } from "../../game/matchController";
import {
  makeDelta,
  makeKeyframe,
  makeMatchStart,
  makePlayerSnap,
  TEST_USER_IDS,
} from "../../game/testing/snapshots";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import type { InputMsg, RoomPlayer } from "../../net/protocol";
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

const now = { t: 10_000 };
let sent: InputMsg[] = [];
// The real match controller wires the HUD flags to the app-wide sampler; it has no way to
// unsubscribe, so it is built once for the file.
const sink = createMatchController({
  sampler: inputSampler,
  send: (m) => sent.push(m),
  isConnected: () => true,
  resync: () => undefined,
  myUserId: () => TEST_USER_IDS[0],
});

function frames(n: number): void {
  const runtime = useRuntimeHolder.getState().runtime!;
  for (let i = 0; i < n; i++) {
    now.t += FRAME_MS;
    runtime.frame(now.t);
  }
}

function startMatch(): void {
  sink.onMatchStart(
    makeMatchStart({
      startsAtTick: STARTS_AT,
      keyframe: makeKeyframe(0, { timeLeft: 180, players: players() }),
    }),
  );
  now.t += 50;
  sink.onSnapshot(makeDelta(STARTS_AT, { players: players(), timeLeft: 180 }));
}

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
    openStages: [],
    players: [],
    matchId: null,
  });
  mocks.leave.mockResolvedValue({ ok: true, value: null });
  sent = [];
  now.t = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => now.t);
  inputSampler.attach();
});
afterEach(() => {
  sink.onRoomLeft();
  inputSampler.detach();
  useRoom.getState().setRoom(null);
  vi.restoreAllMocks();
  mocks.leave.mockReset();
});

describe("SettingsOverlay", () => {
  it("is closed by default and the gear state opens it", () => {
    render(<SettingsOverlay />);
    expect(screen.queryByTestId("settings-overlay")).toBeNull();
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    expect(screen.getByTestId("settings-overlay")).toBeInTheDocument();
    expect(screen.getByText("The match keeps going while this is open!")).toBeInTheDocument();
  });

  it("the match keeps running while it is open: one zero input per tick, snapshots still apply", () => {
    startMatch();
    render(
      <>
        <TimerBox />
        <SettingsOverlay />
      </>,
    );
    frames(5);
    key("keydown", "KeyD");
    frames(3);
    expect(sent.at(-1)?.mx).toBe(1);
    key("keyup", "KeyD");

    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    const before = sent.length;
    const lastSeq = sent.at(-1)!.seq;
    frames(6);
    key("keydown", "KeyD");
    frames(6);
    const during = sent.slice(before);
    expect(during.map((m) => m.seq)).toEqual(
      Array.from({ length: during.length }, (_, i) => lastSeq + 1 + i),
    );
    expect(during).toHaveLength(12);
    expect(during.every((m) => !m.mx && !m.my && !m.prep)).toBe(true);

    expect(screen.getByTestId("hud-timer")).toHaveAttribute("data-seconds", "180");
    now.t += 50;
    act(() => sink.onSnapshot(makeDelta(STARTS_AT + 6, { players: players(), timeLeft: 120 })));
    frames(2);
    expect(screen.getByTestId("hud-timer")).toHaveAttribute("data-seconds", "120");
  });

  it("a key held when the overlay closes sends no input until it is pressed again", () => {
    startMatch();
    render(<SettingsOverlay />);
    frames(2);
    key("keydown", "KeyD");
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    key("keydown", "KeyD");
    act(() => useMatchHud.getState().set({ overlayOpen: false }));
    const before = sent.length;
    frames(4);
    expect(sent.slice(before).every((m) => !m.mx)).toBe(true);
    key("keyup", "KeyD");
    key("keydown", "KeyD");
    frames(2);
    expect(sent.at(-1)?.mx).toBe(1);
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

  it("keeps Leave match out of the part that scrolls, on every tab", async () => {
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    for (const tab of ["audio", "graphics", "controls", "language"]) {
      await userEvent.click(screen.getByTestId(`settings-tab-${tab}`));
      const panel = screen.getByRole("tabpanel");
      expect(panel).not.toContainElement(screen.getByTestId("settings-leave-match"));
      expect(screen.queryAllByTestId("settings-bind-reset")).toHaveLength(
        tab === "controls" ? 1 : 0,
      );
    }
    await userEvent.click(screen.getByTestId("settings-tab-controls"));
    expect(screen.getByRole("tabpanel")).not.toContainElement(
      screen.getByTestId("settings-bind-reset"),
    );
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

  it.each([
    { others: 0, en: "leaving ends the match", vi: "trận đấu kết thúc" },
    { others: 1, en: "Your team keeps cooking without you", vi: "Cả đội sẽ nấu tiếp" },
  ])("says what leaving does with $others other players", async ({ others, en, vi: inVi }) => {
    const member = (slot: 0 | 1): RoomPlayer => ({
      userId: TEST_USER_IDS[slot]!,
      slot,
      displayName: `Chef${slot}`,
      chefId: "tomato",
      ready: false,
      connected: slot === 0, // an away player still holds a slot, so the match goes on
    });
    const current = useRoom.getState().room!;
    const players = others === 0 ? [member(0)] : [member(0), member(1)];
    useRoom.getState().setRoom({ ...current, players });
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    await userEvent.click(screen.getByTestId("settings-leave-match"));
    expect(screen.getByText(en, { exact: false })).toBeInTheDocument();
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByText(inVi, { exact: false })).toBeInTheDocument();
  });

  it("shows the error when leaving fails", async () => {
    mocks.leave.mockResolvedValue({ ok: false, code: "network" });
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    await userEvent.click(screen.getByTestId("settings-leave-match"));
    await userEvent.click(screen.getByTestId("settings-leave-confirm"));
    await screen.findByRole("alert");
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByRole("alert")).toHaveTextContent(createT("vi")("error.network"));
    act(() => useLanguage.getState().setLang("en"));
  });

  it("Escape during a conflict cancels the conflict and keeps the overlay open", async () => {
    startMatch();
    render(<SettingsOverlay />);
    act(() => useMatchHud.getState().set({ overlayOpen: true }));
    await userEvent.click(screen.getByTestId("settings-tab-controls"));
    await userEvent.click(screen.getByTestId("settings-bind-throw-0"));
    key("keydown", "KeyE");
    expect(screen.getByTestId("settings-bind-conflict")).toBeInTheDocument();
    key("keydown", "Escape");
    expect(screen.queryByTestId("settings-bind-conflict")).toBeNull();
    expect(useMatchHud.getState().overlayOpen).toBe(true);
    expect(screen.getByTestId("settings-overlay")).toBeInTheDocument();
  });
});
