import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMatchHud } from "../state/matchHud";
import { useToasts } from "../state/toasts";
import { hudLayoutFor, TOAST_COMPACT_HEIGHT, TOAST_GAP } from "./hudLayout";
import { Modal } from "./Modal";
import { ToastHost } from "./Toast";

beforeEach(() => {
  vi.useFakeTimers();
  useToasts.setState({ items: [] });
});
afterEach(() => vi.useRealTimers());

describe("ToastHost", () => {
  it("shows at most 3 toasts, dropping the oldest", () => {
    render(<ToastHost />);
    act(() => {
      for (const n of [1, 2, 3, 4]) useToasts.getState().push("info", `Toast ${n}`);
    });
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(screen.queryByText("Toast 1")).not.toBeInTheDocument();
    expect(screen.getByText("Toast 4")).toBeInTheDocument();
  });

  it("dismisses info after 4 s and errors after 6 s", () => {
    render(<ToastHost />);
    act(() => {
      useToasts.getState().push("info", "Info one");
      useToasts.getState().push("error", "Error one");
    });
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.queryByText("Info one")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Error one");
    act(() => void vi.advanceTimersByTime(1100));
    expect(screen.queryByText("Error one")).not.toBeInTheDocument();
  });

  it("sits below the HUD band during a match, clear of the order cards and the score cluster", () => {
    const { rerender } = render(<ToastHost />);
    const host = () => screen.getByTestId("toast-host").firstElementChild as HTMLElement;
    act(() => useToasts.getState().push("warning", "Hot"));
    expect(host().style.top).toBe("");
    act(() => useMatchHud.getState().set({ phase: "playing" }));
    rerender(<ToastHost />);
    const band = hudLayoutFor({ width: window.innerWidth, height: window.innerHeight }).band;
    expect(host().style.top).toBe(`${band + 8}px`);
    act(() => useMatchHud.getState().reset());
    expect(host().style.top).toBe("");
  });

  describe("in a 640×360 window during a match", () => {
    const size = { innerWidth: window.innerWidth, innerHeight: window.innerHeight };
    beforeEach(() => {
      Object.assign(window, { innerWidth: 640, innerHeight: 360 });
      useMatchHud.getState().set({ phase: "playing" });
    });
    afterEach(() => {
      Object.assign(window, size);
      useMatchHud.getState().reset();
    });
    const visibleTexts = () => screen.queryAllByRole("status").map((el) => el.textContent);

    it("shows only the newest of a 3-toast stack, compact, so it stays above 40 % of the height", () => {
      render(<ToastHost />);
      act(() => {
        for (const n of [1, 2, 3]) useToasts.getState().push("warning", `Toast ${n}`);
      });
      expect(visibleTexts()).toEqual(["Toast 3"]);
      expect(screen.getAllByTestId("toast").filter((el) => !el.hidden)).toHaveLength(1);
      expect(screen.getByRole("status").closest("[data-testid=toast]")?.className).toContain(
        "compact",
      );
      const host = screen.getByTestId("toast-host").firstElementChild as HTMLElement;
      const bottom = parseFloat(host.style.top) + TOAST_COMPACT_HEIGHT;
      expect(host.style.top).toBe(
        `${hudLayoutFor({ width: 640, height: 360 }).band + TOAST_GAP}px`,
      );
      expect(bottom).toBeLessThanOrEqual(0.4 * 360);
    });

    it("clamps a long message to one line and keeps the whole text in the title and the live region", () => {
      const long =
        "Không thể kết nối tới máy chủ, hãy kiểm tra mạng của bạn rồi thử lại sau một lát nhé";
      render(<ToastHost />);
      act(() => void useToasts.getState().push("info", long));
      const text = screen.getByRole("status");
      expect(text).toHaveTextContent(long);
      expect(text).toHaveAttribute("title", long);
    });

    it("shows the newest error while one is active, otherwise the newest toast", () => {
      render(<ToastHost />);
      act(() => {
        useToasts.getState().push("error", "Connection lost");
        useToasts.getState().push("info", "Copied");
        useToasts.getState().push("warning", "Hot");
      });
      expect(visibleTexts()).toEqual([]);
      expect(screen.getByRole("alert")).toHaveTextContent("Connection lost");
      act(() => void useToasts.getState().push("error", "Second error"));
      expect(screen.getByRole("alert")).toHaveTextContent("Second error");
      // the errors expire (6 s); the others (4 s) expired earlier, so nothing is left
      act(() => void vi.advanceTimersByTime(6100));
      expect(screen.queryAllByTestId("toast")).toHaveLength(0);
    });

    it("counts a toast's lifetime from its push, shown or not, and never announces it again", () => {
      render(<ToastHost />);
      act(() => void useToasts.getState().push("info", "Old"));
      act(() => void vi.advanceTimersByTime(3000));
      act(() => void useToasts.getState().push("info", "New"));
      expect(visibleTexts()).toEqual(["New"]);
      act(() => void vi.advanceTimersByTime(1100)); // Old's 4 s are up
      expect(screen.queryByText("Old")).not.toBeInTheDocument();
      expect(visibleTexts()).toEqual(["New"]);
      expect(screen.getByText("New")).toBeVisible();
    });

    it("keeps the element of a hidden toast when it comes back (no second announcement)", () => {
      render(<ToastHost />);
      act(() => void useToasts.getState().push("info", "First"));
      act(() => void useToasts.getState().push("info", "Second"));
      const second = screen.getByText("Second");
      act(() => void useToasts.getState().dismiss(useToasts.getState().items[1]?.id ?? 0));
      const first = screen.getByText("First");
      expect(first).toBeVisible();
      act(() => void useToasts.getState().push("info", "Third"));
      expect(screen.getByText("First")).toBe(first);
      expect(second).not.toBeInTheDocument();
    });

    it("is not compact outside a match (the menu screens keep all three, full size)", () => {
      act(() => useMatchHud.getState().reset());
      render(<ToastHost />);
      act(() => {
        for (const n of [1, 2, 3]) useToasts.getState().push("info", `Toast ${n}`);
      });
      expect(screen.getAllByTestId("toast")).toHaveLength(3);
      expect(screen.getAllByTestId("toast")[0]?.className).not.toContain("compact");
    });
  });

  it("is a polite live region and the close button dismisses", async () => {
    vi.useRealTimers();
    render(<ToastHost />);
    expect(screen.queryAllByTestId("toast")).toHaveLength(0);
    act(() => void useToasts.getState().push("success", "Saved"));
    expect(screen.getByTestId("toast")).toHaveAttribute("data-variant", "success");
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    expect(screen.getByRole("status")).not.toContainElement(
      screen.getByRole("button", { name: "Close" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("clears timers on unmount", () => {
    const { unmount } = render(<ToastHost />);
    act(() => void useToasts.getState().push("info", "Bye"));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pauses while hovered or focused and resumes afterwards", () => {
    render(<ToastHost />);
    act(() => void useToasts.getState().push("info", "Hold"));
    const toast = screen.getByTestId("toast");
    act(() => void vi.advanceTimersByTime(3000));
    fireEvent.mouseEnter(toast);
    act(() => void vi.advanceTimersByTime(10000));
    expect(screen.getByText("Hold")).toBeInTheDocument();
    fireEvent.mouseLeave(toast);
    act(() => void vi.advanceTimersByTime(900));
    expect(screen.getByText("Hold")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.queryByText("Hold")).not.toBeInTheDocument();

    act(() => void useToasts.getState().push("info", "Focus"));
    const button = screen.getByRole("button", { name: "Close" });
    fireEvent.focus(button);
    act(() => void vi.advanceTimersByTime(10000));
    expect(screen.getByText("Focus")).toBeInTheDocument();
    fireEvent.blur(button);
    act(() => void vi.advanceTimersByTime(4100));
    expect(screen.queryByText("Focus")).not.toBeInTheDocument();
  });

  it("clears the timer on manual dismiss and for a toast dropped from the queue", () => {
    render(<ToastHost />);
    act(() => {
      for (const n of [1, 2, 3]) useToasts.getState().push("info", `T${n}`);
    });
    expect(vi.getTimerCount()).toBe(3);
    act(() => void useToasts.getState().push("info", "T4"));
    expect(vi.getTimerCount()).toBe(3);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0] as HTMLElement);
    expect(vi.getTimerCount()).toBe(2);
  });

  it("stays reachable while a modal is open", async () => {
    vi.useRealTimers();
    render(
      <>
        <ToastHost />
        <Modal open onClose={() => undefined} title="Busy">
          body
        </Modal>
      </>,
    );
    act(() => void useToasts.getState().push("error", "Boom"));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Boom");
    expect(alert.closest("[inert]")).toBeNull();
    const toast = screen.getByTestId("toast");
    await userEvent.click(within(toast).getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Boom")).not.toBeInTheDocument();
  });
});
