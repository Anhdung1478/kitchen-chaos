import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMatchHud } from "../state/matchHud";
import { useToasts, type ToastItem } from "../state/toasts";
import { hudLayoutFor, TOAST_COMPACT_HEIGHT, toastDock } from "./hudLayout";
import { Modal } from "./Modal";
import { ToastHost } from "./Toast";

beforeEach(() => {
  vi.useFakeTimers();
  useToasts.setState({ items: [] });
});
afterEach(() => vi.useRealTimers());

/** The toast elements' texts, hidden ones included; and only the ones that are shown. */
const allTexts = () => screen.queryAllByTestId("toast").map((el) => el.textContent);
const visibleTexts = () =>
  screen
    .queryAllByTestId("toast")
    .filter((el) => !el.hidden)
    .map((el) => el.textContent);
const announced = () => (id: "status" | "alert") =>
  within(screen.getByTestId("toast-announcer")).getByRole(id);

describe("ToastHost", () => {
  it("starts beside the lobby's copy button, and in the middle on other screens", () => {
    const copy = document.createElement("button");
    copy.setAttribute("data-testid", "lobby-copy");
    copy.getBoundingClientRect = () => ({ right: 498.4 }) as DOMRect;
    document.body.append(copy);
    render(<ToastHost />);
    act(() => useToasts.getState().push("success", "Copied"));
    const host = screen.getByTestId("toast").parentElement as HTMLElement;
    expect(host).toHaveClass("beside");
    expect(host.style.getPropertyValue("--toast-clear-of")).toBe("499px");
    copy.remove();
    act(() => useToasts.getState().push("info", "Elsewhere"));
    expect(host).not.toHaveClass("beside");
  });

  it("shows at most 3 toasts, dropping the oldest", () => {
    render(<ToastHost />);
    act(() => {
      for (const n of [1, 2, 3, 4]) useToasts.getState().push("info", `Toast ${n}`);
    });
    expect(allTexts()).toEqual(["Toast 2", "Toast 3", "Toast 4"]);
  });

  it("dismisses info after 4 s and errors after 6 s", () => {
    render(<ToastHost />);
    act(() => {
      useToasts.getState().push("info", "Info one");
      useToasts.getState().push("error", "Error one");
    });
    act(() => void vi.advanceTimersByTime(5000));
    expect(allTexts()).toEqual(["Error one"]);
    act(() => void vi.advanceTimersByTime(1100));
    expect(allTexts()).toEqual([]);
  });

  it("hangs under the score cluster during a match, one toast at a time", () => {
    const { rerender } = render(<ToastHost />);
    const host = () => screen.getByTestId("toast-host").firstElementChild as HTMLElement;
    act(() => useToasts.getState().push("warning", "Hot"));
    expect(host().style.top).toBe("");
    act(() => useMatchHud.getState().set({ phase: "playing" }));
    rerender(<ToastHost />);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    expect(host().style.top).toBe(`${toastDock(viewport).offset}px`);
    expect(host().style.right).toBe(`${hudLayoutFor(viewport).side}px`);
    act(() => useToasts.getState().push("warning", "Fire"));
    expect(visibleTexts()).toEqual(["Fire"]);
    act(() => useMatchHud.getState().reset());
    expect(host().style.top).toBe("");
    // What still waited then is old news.
    expect(allTexts()).toEqual(["Fire"]);
  });

  describe("in a match", () => {
    const push = (...news: [ToastItem["variant"], string][]) =>
      act(() => {
        for (const [variant, text] of news) useToasts.getState().push(variant, text);
      });
    const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    beforeEach(() => {
      useMatchHud.getState().set({ phase: "playing" });
      render(<ToastHost />);
    });
    afterEach(() => act(() => useMatchHud.getState().reset()));

    it("shows a warning its full time before a notice of the same moment, then the notice", () => {
      push(["warning", "Fire"], ["info", "Combo lost"]);
      expect(announced()("status").textContent).toBe("FireCombo lost");
      expect(visibleTexts()).toEqual(["Fire"]);
      pass(3990);
      expect(visibleTexts()).toEqual(["Fire"]);
      pass(20);
      expect(visibleTexts()).toEqual(["Combo lost"]);
      pass(3980);
      expect(visibleTexts()).toEqual(["Combo lost"]);
      pass(20);
      expect(allTexts()).toEqual([]);
    });

    it("shows the newer of two warnings first, and the older for the rest of its time", () => {
      push(["warning", "Hot"]);
      pass(1000);
      push(["warning", "Fire"]);
      expect(visibleTexts()).toEqual(["Fire"]);
      pass(4000);
      expect(visibleTexts()).toEqual(["Hot"]);
      pass(2990);
      expect(visibleTexts()).toEqual(["Hot"]);
      pass(20);
      expect(allTexts()).toEqual([]);
    });

    it("drops a notice that waited 8 s, and never a warning or an error", () => {
      push(["warning", "One"], ["info", "Notice"], ["warning", "Two"], ["error", "Bad"]);
      pass(6000);
      expect(visibleTexts()).toEqual(["Two"]);
      pass(1990);
      expect(allTexts()).toContain("Notice");
      pass(20);
      expect(allTexts()).toEqual(["One", "Two"]);
      pass(2000);
      expect(visibleTexts()).toEqual(["One"]);
    });

    it("loses no warning to a run of notices", () => {
      push(["warning", "Fire"], ["info", "A"], ["info", "B"], ["info", "C"], ["info", "D"]);
      expect(visibleTexts()).toEqual(["Fire"]);
    });

    it("empties when the match ends: what waits goes at once, what is seen in its time", () => {
      push(["warning", "Hot"], ["info", "Combo lost"], ["warning", "Fire"]);
      pass(1000);
      act(() => useMatchHud.getState().set({ phase: "ended" }));
      expect(allTexts()).toEqual(["Fire"]);
      pass(3010);
      expect(allTexts()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("keeps an error that waits, and the news that comes as the match ends", () => {
      push(["error", "First"], ["error", "Second"], ["info", "Combo lost"]);
      act(() => {
        useToasts.getState().push("warning", "Room closed");
        useMatchHud.getState().reset();
      });
      expect(visibleTexts()).toEqual(["First", "Second", "Room closed"]);
    });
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
    it("shows only the newest of a 3-toast stack, compact, docked on the bottom edge", () => {
      render(<ToastHost />);
      act(() => {
        for (const n of [1, 2, 3]) useToasts.getState().push("warning", `Toast ${n}`);
      });
      expect(visibleTexts()).toEqual(["Toast 3"]);
      expect(screen.getAllByTestId("toast").filter((el) => !el.hidden)).toHaveLength(1);
      expect(screen.getAllByTestId("toast").find((el) => !el.hidden)?.className).toContain(
        "compact",
      );
      const host = screen.getByTestId("toast-host").firstElementChild as HTMLElement;
      const dock = toastDock({ width: 640, height: 360 });
      expect(host.style.top).toBe("auto");
      expect(host.style.bottom).toBe(`${dock.offset}px`);
      expect(360 - dock.offset - TOAST_COMPACT_HEIGHT).toBeCloseTo(314.8);
    });

    it("moves into the HUD band beside the order cards while the controls hint is on screen, and back when it is gone", () => {
      vi.useFakeTimers();
      const hint = document.createElement("ul");
      hint.setAttribute("data-testid", "hud-controls");
      const queue = document.createElement("div");
      queue.setAttribute("data-testid", "hud-orders");
      const card = document.createElement("div");
      card.getBoundingClientRect = () => ({ right: 104 }) as DOMRect;
      queue.appendChild(card);
      document.body.append(hint, queue);
      render(<ToastHost />);
      act(() => void useToasts.getState().push("info", "Hello"));
      const host = screen.getByTestId("toast-host").firstElementChild as HTMLElement;
      act(() => void vi.advanceTimersByTime(250));
      expect(host.style.top).toBe(`${hudLayoutFor({ width: 640, height: 360 }).top}px`);
      expect(host.style.left).toBe("112px");
      expect(host.style.right).toBe("118px");
      hint.remove();
      act(() => void vi.advanceTimersByTime(250));
      expect(host.style.top).toBe("auto");
      expect(host.style.left).toBe("");
      queue.remove();
    });

    it("clamps a long message to one line and keeps the whole text in the title and the live region", () => {
      const long =
        "Không thể kết nối tới máy chủ, hãy kiểm tra mạng của bạn rồi thử lại sau một lát nhé";
      render(<ToastHost />);
      act(() => void useToasts.getState().push("info", long));
      const text = screen.getByTestId("toast").querySelector("[title]");
      expect(text).toHaveTextContent(long);
      expect(text).toHaveAttribute("title", long);
      expect(announced()("status")).toHaveTextContent(long);
    });

    it("shows the newest error while one is active, otherwise the newest toast", () => {
      render(<ToastHost />);
      act(() => {
        useToasts.getState().push("error", "Connection lost");
        useToasts.getState().push("info", "Copied");
        useToasts.getState().push("warning", "Hot");
      });
      expect(visibleTexts()).toEqual(["Connection lost"]);
      act(() => void useToasts.getState().push("error", "Second error"));
      expect(visibleTexts()).toEqual(["Second error"]);
      // each error has its 6 s, then the warning its 4; the notice is too old by then
      act(() => void vi.advanceTimersByTime(6000));
      expect(visibleTexts()).toEqual(["Connection lost"]);
      act(() => void vi.advanceTimersByTime(6000));
      expect(visibleTexts()).toEqual(["Hot"]);
      act(() => void vi.advanceTimersByTime(4000));
      expect(screen.queryAllByTestId("toast")).toHaveLength(0);
    });

    it("counts a toast's lifetime only while it is shown", () => {
      render(<ToastHost />);
      act(() => void useToasts.getState().push("info", "Old"));
      act(() => void vi.advanceTimersByTime(3000));
      act(() => void useToasts.getState().push("info", "New"));
      expect(visibleTexts()).toEqual(["New"]);
      act(() => void vi.advanceTimersByTime(4000));
      expect(visibleTexts()).toEqual(["Old"]); // it has 1 s left
      act(() => void vi.advanceTimersByTime(1000));
      expect(allTexts()).toEqual([]);
    });

    it("keeps the element of a hidden toast when it comes back (no second announcement)", () => {
      render(<ToastHost />);
      act(() => void useToasts.getState().push("info", "First"));
      act(() => void useToasts.getState().push("info", "Second"));
      const [first, second] = screen.getAllByTestId("toast") as [HTMLElement, HTMLElement];
      expect(first.hidden).toBe(true);
      act(() => void useToasts.getState().dismiss(useToasts.getState().items[1]?.id ?? 0));
      expect(first.hidden).toBe(false);
      expect(second).not.toBeInTheDocument();
      act(() => void useToasts.getState().push("info", "Third"));
      expect(screen.getAllByTestId("toast")[0]).toBe(first);
      expect(first.hidden).toBe(true);
    });

    it("announces a toast that is not the visible one at push, and showing it later adds nothing", () => {
      render(<ToastHost />);
      const region = () => announced()("status");
      const alerts = () => announced()("alert");
      act(() => void useToasts.getState().push("error", "Connection lost"));
      expect(alerts()).toHaveTextContent("Connection lost");
      act(() => void useToasts.getState().push("info", "Copied"));
      // Copied is hidden (the error is the visible one) but is announced now, once
      expect(visibleTexts()).toEqual(["Connection lost"]);
      expect(region()).toHaveTextContent("Copied");
      act(() => void useToasts.getState().push("error", "Second error"));
      expect(alerts().querySelectorAll("p")).toHaveLength(2);
      const mutations: MutationRecord[] = [];
      const watch = new MutationObserver((records) => mutations.push(...records));
      watch.observe(screen.getByTestId("toast-announcer"), {
        subtree: true,
        childList: true,
        characterData: true,
      });
      // both errors go; the info toast is shown for the first time
      act(() => {
        for (const item of useToasts.getState().items) {
          if (item.variant === "error") useToasts.getState().dismiss(item.id);
        }
      });
      expect(visibleTexts()).toEqual(["Copied"]);
      watch.takeRecords().forEach((r) => mutations.push(r));
      // nothing was added to either live region (only the dismissed errors' lines were removed)
      expect(mutations.every((m) => m.addedNodes.length === 0)).toBe(true);
      watch.disconnect();
    });

    it("keeps the live roles off the toast elements, in every stack, and uses the visually hidden class", () => {
      render(<ToastHost />);
      act(() => {
        useToasts.getState().push("error", "E");
        useToasts.getState().push("info", "I");
      });
      for (const el of screen.getAllByTestId("toast")) {
        expect(el.querySelector("[role], [aria-live]")).toBeNull();
      }
      expect(screen.getByTestId("toast-announcer")).toHaveClass("kc-visually-hidden");
      expect(announced()("status")).toHaveAttribute("aria-live", "polite");
      expect(announced()("alert")).toHaveAttribute("aria-live", "assertive");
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
    expect(announced()("status")).toHaveTextContent("Saved");
    expect(announced()("status")).not.toContainElement(
      screen.getByRole("button", { name: "Close" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(allTexts()).toEqual([]);
    expect(announced()("status").querySelectorAll("p")).toHaveLength(0);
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
    expect(allTexts()).toEqual(["Hold"]);
    fireEvent.mouseLeave(toast);
    act(() => void vi.advanceTimersByTime(900));
    expect(allTexts()).toEqual(["Hold"]);
    act(() => void vi.advanceTimersByTime(200));
    expect(allTexts()).toEqual([]);

    act(() => void useToasts.getState().push("info", "Focus"));
    const button = screen.getByRole("button", { name: "Close" });
    fireEvent.focus(button);
    act(() => void vi.advanceTimersByTime(10000));
    expect(allTexts()).toEqual(["Focus"]);
    fireEvent.blur(button);
    act(() => void vi.advanceTimersByTime(4100));
    expect(allTexts()).toEqual([]);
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
    expect(allTexts()).toEqual([]);
  });
});
