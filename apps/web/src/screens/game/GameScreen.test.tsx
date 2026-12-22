import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import { useLanguage } from "../../i18n/language";
import { TEST_MATCH_ID } from "../../game/testing/snapshots";
import { thumbnails } from "../../scene/thumbnails";
import { matchIconKeys } from "../../scene/thumbnailsPreload";
import { makeTestRuntime, type TestRuntime } from "../../scene/testing/testRuntime";
import type { RoomState } from "../../net/protocol";
import { useMatchHud } from "../../state/matchHud";
import { useRoom } from "../../state/room";
import { GameScreen, NO_RUNTIME_GRACE_MS } from "./GameScreen";

vi.mock("@react-three/fiber", () => ({
  Canvas: () => <div data-testid="r3f-canvas" />,
  useFrame: () => undefined,
  useThree: () => undefined,
}));

const mocks = vi.hoisted(() => ({ leave: vi.fn() }));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));

let rt: TestRuntime | null = null;

const NEXT_MATCH_ID = "00000000-0000-4000-8000-0000000000bb";

function roomIn(phase: RoomState["phase"], matchId: string | null = TEST_MATCH_ID): RoomState {
  return {
    code: "ABC234",
    phase,
    hostUserId: "11111111-1111-4111-8111-111111111111",
    levelId: "starter-kitchen",
    openStages: [],
    players: [],
    matchId,
  };
}

function bumpGeneration(runtime: TestRuntime["runtime"] | null): void {
  act(() => useRuntimeHolder.setState((s) => ({ runtime, generation: s.generation + 1 })));
}

describe("GameScreen", () => {
  // The canvas is a lazy chunk; loading its module graph first keeps the tests independent of how
  // long the first transform takes on a busy machine.
  beforeAll(async () => {
    await import("../../scene/GameCanvas");
  }, 30_000);

  beforeEach(() => {
    useLanguage.getState().setLang("en");
    mocks.leave.mockResolvedValue({ ok: true, value: null });
    useRoom.getState().setRoom(roomIn("playing"));
    useRoom.getState().setStatus("connected");
  });
  afterEach(() => {
    vi.useRealTimers();
    useRuntimeHolder.setState({ runtime: null });
    useMatchHud.getState().reset();
    useRoom.getState().setRoom(null);
    useRoom.getState().setStatus("idle");
    rt?.dispose();
    rt = null;
  });

  it("tells the icon service while a match is on, and lets go when it ends or the screen leaves", () => {
    const busy = vi.spyOn(thumbnails, "setBusy");
    const { unmount } = render(<GameScreen />);
    act(() => useMatchHud.getState().set({ phase: "playing" }));
    expect(busy).toHaveBeenLastCalledWith(true);
    act(() => useMatchHud.getState().set({ phase: "ended" }));
    expect(busy).toHaveBeenLastCalledWith(false);
    act(() => useMatchHud.getState().set({ phase: "countdown" }));
    expect(busy).toHaveBeenLastCalledWith(true);
    unmount();
    expect(busy).toHaveBeenLastCalledWith(false);
  });

  it("tells the icon service while play is on (countdown and the end are not play)", () => {
    const playing = vi.spyOn(thumbnails, "setPlaying");
    const { unmount } = render(<GameScreen />);
    act(() => useMatchHud.getState().set({ phase: "countdown" }));
    expect(playing).toHaveBeenLastCalledWith(false);
    act(() => useMatchHud.getState().set({ phase: "playing" }));
    expect(playing).toHaveBeenLastCalledWith(true);
    act(() => useMatchHud.getState().set({ phase: "ended" }));
    expect(playing).toHaveBeenLastCalledWith(false);
    act(() => useMatchHud.getState().set({ phase: "playing" }));
    unmount();
    expect(playing).toHaveBeenLastCalledWith(false);
  });

  it("preloads every icon the match's order cards can show once the match is on, not before", () => {
    const preload = vi.spyOn(thumbnails, "preload").mockImplementation(() => undefined);
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    act(() => useMatchHud.getState().set({ phase: "none" }));
    render(<GameScreen />);
    expect(preload).not.toHaveBeenCalled();
    act(() => useMatchHud.getState().set({ phase: "countdown" }));
    expect(preload).toHaveBeenCalledWith(matchIconKeys(rt.runtime.level.def.menu));
    expect(preload.mock.calls[0]?.[0]).toContain(`dish:${rt.runtime.level.def.menu[0]}`);
  });

  it("makes the icon context at match entry, before the preload", () => {
    const order: string[] = [];
    vi.spyOn(thumbnails, "prepare").mockImplementation(() => order.push("prepare"));
    vi.spyOn(thumbnails, "preload").mockImplementation(() => order.push("preload"));
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    act(() => useMatchHud.getState().set({ phase: "none" }));
    render(<GameScreen />);
    expect(order).toEqual([]);
    act(() => useMatchHud.getState().set({ phase: "countdown" }));
    expect(order).toEqual(["prepare", "preload"]);
  });

  it("entering a match already in play (a reload), tells the service play is on before prepare", () => {
    const order: string[] = [];
    vi.spyOn(thumbnails, "setPlaying").mockImplementation((on) => order.push(`playing ${on}`));
    vi.spyOn(thumbnails, "prepare").mockImplementation(() => order.push("prepare"));
    vi.spyOn(thumbnails, "preload").mockImplementation(() => order.push("preload"));
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    act(() => useMatchHud.getState().set({ phase: "playing" }));
    render(<GameScreen />);
    expect(order).toEqual(["playing true", "prepare", "preload"]);
  });

  it("shows the loader while there is no runtime", () => {
    render(<GameScreen />);
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("game-canvas")).toBeNull();
    expect(screen.queryByTestId("game-no-runtime")).toBeNull();
  });

  it("renders the canvas once a runtime exists, with the countdown over it", async () => {
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    act(() => useMatchHud.getState().set({ countdown: 3 }));
    render(<GameScreen />);
    expect(screen.queryByTestId("app-loading")).toBeNull();
    const canvas = screen.getByTestId("game-canvas");
    expect(canvas).toContainElement(await screen.findByTestId("r3f-canvas"));
    expect(screen.getByTestId("hud-countdown")).toHaveAttribute("data-n", "3");
  });

  it("gives a new runtime (restart, rejoin) a fresh canvas", async () => {
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    render(<GameScreen />);
    const first = await screen.findByTestId("r3f-canvas");
    const second = makeTestRuntime();
    bumpGeneration(second.runtime);
    expect(screen.getByTestId("r3f-canvas")).not.toBe(first);
    second.dispose();
  });

  it("offers Leave room when a match:start while on screen built no runtime", async () => {
    render(<GameScreen />);
    bumpGeneration(null);
    const panel = screen.getByTestId("game-no-runtime");
    expect(panel).toHaveTextContent("Oops, something went wrong.");
    await userEvent.click(screen.getByRole("button", { name: "Leave room" }));
    expect(mocks.leave).toHaveBeenCalledTimes(1);
  });

  it("offers Leave room when no runtime arrives within the grace period", () => {
    vi.useFakeTimers();
    render(<GameScreen />);
    act(() => vi.advanceTimersByTime(NO_RUNTIME_GRACE_MS - 1));
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("game-no-runtime")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  it("shows the leave error when leaving fails", async () => {
    mocks.leave.mockResolvedValue({ ok: false, code: "timeout" });
    render(<GameScreen />);
    bumpGeneration(null);
    await userEvent.click(screen.getByRole("button", { name: "Leave room" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The kitchen didn't answer.");
  });

  it("keeps loading when the room is not in a match", () => {
    vi.useFakeTimers();
    useRoom.getState().setRoom(roomIn("results"));
    render(<GameScreen />);
    bumpGeneration(null);
    act(() => vi.advanceTimersByTime(NO_RUNTIME_GRACE_MS));
    expect(screen.queryByTestId("game-no-runtime")).toBeNull();
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
  });

  it("does not take a generation left over from an earlier match for a failure", () => {
    act(() => useRuntimeHolder.setState((s) => ({ runtime: null, generation: s.generation + 5 })));
    render(<GameScreen />);
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    expect(screen.getByTestId("game-canvas")).toBeInTheDocument();
  });

  it("takes the previous match's runtime for none: loader, then the new match's canvas", async () => {
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    useRoom.getState().setRoom(roomIn("countdown", NEXT_MATCH_ID));
    render(<GameScreen />);
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("game-canvas")).toBeNull();
    const next = makeTestRuntime({ matchId: NEXT_MATCH_ID });
    bumpGeneration(next.runtime);
    expect(await screen.findByTestId("r3f-canvas")).toBeInTheDocument();
    next.dispose();
  });

  it("offers Leave room when the new match's runtime never replaces the previous one", () => {
    vi.useFakeTimers();
    rt = makeTestRuntime();
    bumpGeneration(rt.runtime);
    useRoom.getState().setRoom(roomIn("countdown", NEXT_MATCH_ID));
    render(<GameScreen />);
    act(() => vi.advanceTimersByTime(NO_RUNTIME_GRACE_MS));
    expect(screen.getByTestId("game-no-runtime")).toBeInTheDocument();
    expect(screen.queryByTestId("game-canvas")).toBeNull();
  });

  it("starts the grace period only once connected", () => {
    vi.useFakeTimers();
    useRoom.getState().setStatus("connecting");
    render(<GameScreen />);
    act(() => vi.advanceTimersByTime(NO_RUNTIME_GRACE_MS * 3));
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    act(() => useRoom.getState().setStatus("connected"));
    act(() => vi.advanceTimersByTime(NO_RUNTIME_GRACE_MS - 1));
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("game-no-runtime")).toBeInTheDocument();
  });

  it("speaks Vietnamese in the fallback", () => {
    useLanguage.getState().setLang("vi");
    render(<GameScreen />);
    bumpGeneration(null);
    expect(screen.getByTestId("game-no-runtime")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rời phòng" })).toBeInTheDocument();
  });
});
