import { act, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderView } from "../../game/entityView";
import type { RenderFrame } from "../../game/runtime";
import { useLanguage } from "../../i18n/language";
import { clearFrame, publishFrame } from "../../scene/frameBus";
import { useMatchHud } from "../../state/matchHud";
import { OrderQueue, ORDER_LEAVE_MS, type OrderMarks } from "./OrderQueue";

const order = (id: number, expiresAtTick = 6000): OrderView => ({
  id,
  recipeId: id % 2 ? "fried-rice" : "banh-mi",
  duration: 100,
  expiresAtTick,
});
const frame = (serverTick: number): RenderFrame =>
  ({ nowMs: 0, serverTick, renderTick: serverTick, chefs: [], flying: new Map() }) as RenderFrame;
const NONE: OrderMarks = new Map();

describe("OrderQueue", () => {
  beforeEach(() => {
    useLanguage.getState().setLang("en");
  });
  afterEach(() => {
    vi.useRealTimers();
    clearFrame();
    useMatchHud.getState().reset();
  });

  it("renders the orders in list order", () => {
    useMatchHud.getState().set({ orders: [order(1), order(2), order(3)] });
    render(<OrderQueue marks={NONE} />);
    const cards = screen.getAllByTestId(/^hud-order-/);
    expect(cards.map((c) => c.dataset.orderId)).toEqual(["1", "2", "3"]);
    expect(screen.getByTestId("hud-order-2")).toHaveAttribute("data-recipe", "banh-mi");
    expect(screen.getByTestId("hud-orders")).toBeInTheDocument();
  });

  it("writes a frame into the bars without rendering again", () => {
    useMatchHud.getState().set({ orders: [order(1), order(2)] });
    const renders = vi.fn();
    render(
      <Profiler id="q" onRender={renders}>
        <OrderQueue marks={NONE} />
      </Profiler>,
    );
    const bar = () => screen.getByTestId("hud-order-1").querySelector("[data-tier]") as HTMLElement;
    const before = renders.mock.calls.length;
    // 100 s = 6000 ticks; 3000 left = half
    act(() => publishFrame(frame(3000)));
    expect(bar().style.width).toBe("50%");
    expect(bar().dataset.tier).toBe("warn");
    act(() => publishFrame(frame(5000)));
    expect(bar().style.width).toBe("16.7%");
    expect(bar().dataset.tier).toBe("danger");
    expect(renders.mock.calls.length).toBe(before);
  });

  it("sets the bars of a card that appears after the last frame", () => {
    act(() => publishFrame(frame(3000)));
    useMatchHud.getState().set({ orders: [order(1)] });
    render(<OrderQueue marks={NONE} />);
    const bar = screen.getByTestId("hud-order-1").querySelector("[data-tier]") as HTMLElement;
    expect(bar.style.width).toBe("50%");
  });

  it("keeps a served card in its place for 300 ms after it leaves the list, then removes it", () => {
    vi.useFakeTimers();
    useMatchHud.getState().set({ orders: [order(1), order(2), order(3)] });
    const { rerender } = render(<OrderQueue marks={NONE} />);
    const marks: OrderMarks = new Map([[2, "served"]]);
    rerender(<OrderQueue marks={marks} />);
    act(() => useMatchHud.getState().set({ orders: [order(1), order(3)] }));
    expect(screen.getByTestId("hud-order-2")).toHaveAttribute("data-status", "served");
    expect(screen.getAllByTestId(/^hud-order-/).map((c) => c.dataset.orderId)).toEqual([
      "1",
      "2",
      "3",
    ]);
    act(() => vi.advanceTimersByTime(ORDER_LEAVE_MS.served - 1));
    expect(screen.queryByTestId("hud-order-2")).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByTestId("hud-order-2")).toBeNull();
    expect(ORDER_LEAVE_MS).toEqual({ served: 300, expired: 180 });
  });

  it("keeps the bar of a leaving card where it was: empty when the order ran out", () => {
    vi.useFakeTimers();
    const bar = (id: number) =>
      screen.getByTestId(`hud-order-${id}`).querySelector("[data-tier]") as HTMLElement;
    useMatchHud.getState().set({ orders: [order(1, 3010), order(2, 6000)] });
    const { rerender } = render(<OrderQueue marks={NONE} />);
    act(() => publishFrame(frame(3000)));
    // the event first, then the list
    rerender(<OrderQueue marks={new Map([[1, "expired"]])} />);
    act(() => useMatchHud.getState().set({ orders: [order(2, 6000)] }));
    expect(screen.getByTestId("hud-order-1")).toHaveAttribute("data-status", "expired");
    expect(bar(1).style.width).toBe("0%");
    expect(bar(1).dataset.tier).toBe("danger");
    // the list first, then the event
    act(() => useMatchHud.getState().set({ orders: [] }));
    rerender(<OrderQueue marks={new Map([[2, "served"]])} />);
    expect(bar(2).style.width).toBe("50%");
  });

  it("also keeps a card whose event arrives after the list changed", () => {
    vi.useFakeTimers();
    useMatchHud.getState().set({ orders: [order(1), order(2)] });
    const { rerender } = render(<OrderQueue marks={NONE} />);
    act(() => useMatchHud.getState().set({ orders: [order(1)] }));
    expect(screen.queryByTestId("hud-order-2")).toBeNull();
    rerender(<OrderQueue marks={new Map([[2, "expired"]])} />);
    expect(screen.getByTestId("hud-order-2")).toHaveAttribute("data-status", "expired");
    act(() => vi.advanceTimersByTime(ORDER_LEAVE_MS.expired));
    expect(screen.queryByTestId("hud-order-2")).toBeNull();
  });

  it("keeps the element of a card that leaves, so that its exit starts once", () => {
    vi.useFakeTimers();
    useMatchHud.getState().set({ orders: [order(1), order(2)] });
    const { rerender } = render(<OrderQueue marks={NONE} />);
    const card = screen.getByTestId("hud-order-1");
    rerender(<OrderQueue marks={new Map([[1, "served"]])} />);
    act(() => useMatchHud.getState().set({ orders: [order(2)] }));
    expect(screen.getByTestId("hud-order-1")).toBe(card);
  });

  it("keeps each leaving card between its neighbours when several leave one after the other", () => {
    vi.useFakeTimers();
    const ids = () => screen.getAllByTestId(/^hud-order-/).map((c) => c.dataset.orderId);
    useMatchHud.getState().set({ orders: [1, 2, 3, 4].map((id) => order(id)) });
    const first: OrderMarks = new Map([[1, "served"]]);
    const both: OrderMarks = new Map([...first, [3, "served"]]);
    const { rerender } = render(<OrderQueue marks={NONE} />);
    rerender(<OrderQueue marks={first} />);
    act(() => useMatchHud.getState().set({ orders: [2, 3, 4].map((id) => order(id)) }));
    act(() => vi.advanceTimersByTime(200));
    rerender(<OrderQueue marks={both} />);
    act(() => useMatchHud.getState().set({ orders: [2, 4].map((id) => order(id)) }));
    expect(ids()).toEqual(["1", "2", "3", "4"]);
    act(() => vi.advanceTimersByTime(100));
    expect(ids()).toEqual(["2", "3", "4"]);
    act(() => vi.advanceTimersByTime(200));
    expect(ids()).toEqual(["2", "4"]);
  });

  it("drops a card without an event at once", () => {
    useMatchHud.getState().set({ orders: [order(1), order(2)] });
    render(<OrderQueue marks={NONE} />);
    act(() => useMatchHud.getState().set({ orders: [] }));
    expect(screen.queryByTestId("hud-order-1")).toBeNull();
    expect(screen.getByText("Orders are on the way…")).toBeInTheDocument();
  });

  it("clears its timers on unmount", () => {
    vi.useFakeTimers();
    useMatchHud.getState().set({ orders: [order(1)] });
    const { rerender, unmount } = render(<OrderQueue marks={NONE} />);
    rerender(<OrderQueue marks={new Map([[1, "served"]])} />);
    act(() => useMatchHud.getState().set({ orders: [] }));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cuts the newest cards that would run under the cluster and counts them", () => {
    useMatchHud.getState().set({ orders: [1, 2, 3, 4, 5, 6].map((id) => order(id)) });
    render(<OrderQueue marks={NONE} viewport={{ width: 640, height: 360 }} />);
    const ids = screen.getAllByTestId(/^hud-order-/).map((c) => c.dataset.orderId);
    expect(ids).toEqual(["1", "2", "3", "4"]);
    expect(screen.getByTestId("hud-orders-more")).toHaveTextContent("+2");
    expect(screen.getByLabelText("2 more orders")).toBeInTheDocument();
  });

  it("lets a card on its way out go at once rather than cut a live one", () => {
    vi.useFakeTimers();
    const vp = { width: 1280, height: 720 };
    const ids = () => screen.getAllByTestId(/^hud-order-/).map((c) => c.dataset.orderId);
    useMatchHud.getState().set({ orders: [1, 2, 3, 4, 5].map((id) => order(id)) });
    const { rerender } = render(<OrderQueue marks={NONE} viewport={vp} />);
    rerender(<OrderQueue marks={new Map([[2, "served"]])} viewport={vp} />);
    act(() => useMatchHud.getState().set({ orders: [1, 3, 4, 5].map((id) => order(id)) }));
    expect(ids()).toEqual(["1", "2", "3", "4", "5"]);
    // The next order comes before the served card has gone: six cards do not fit, five orders do.
    act(() => useMatchHud.getState().set({ orders: [1, 3, 4, 5, 6].map((id) => order(id)) }));
    expect(ids()).toEqual(["1", "3", "4", "5", "6"]);
    expect(screen.queryByTestId("hud-orders-more")).toBeNull();
  });

  it("shows no chip when every card fits", () => {
    useMatchHud.getState().set({ orders: [1, 2, 3].map((id) => order(id)) });
    render(<OrderQueue marks={NONE} viewport={{ width: 1280, height: 720 }} />);
    expect(screen.getAllByTestId(/^hud-order-/)).toHaveLength(3);
    expect(screen.queryByTestId("hud-orders-more")).toBeNull();
  });
});
