import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useRuntimeHolder } from "../../game/matchController";
import { useLanguage } from "../../i18n/language";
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

function roomIn(phase: RoomState["phase"]): RoomState {
  return {
    code: "ABC234",
    phase,
    hostUserId: "11111111-1111-4111-8111-111111111111",
    levelId: "starter-kitchen",
    players: [],
    matchId: null,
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
  });
  afterEach(() => {
    vi.useRealTimers();
    useRuntimeHolder.setState({ runtime: null });
    useMatchHud.getState().reset();
    useRoom.getState().setRoom(null);
    rt?.dispose();
    rt = null;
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

  it("speaks Vietnamese in the fallback", () => {
    useLanguage.getState().setLang("vi");
    render(<GameScreen />);
    bumpGeneration(null);
    expect(screen.getByTestId("game-no-runtime")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rời phòng" })).toBeInTheDocument();
  });
});
